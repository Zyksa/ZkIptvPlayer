import { AppError } from '@/contracts'
import type { Account, AccountData, AccountDraft, AppStorage, Preferences } from '@/contracts'
import { hashText } from '@/domain/ids'
import { cleanData, emptyData, isFields, limitData, MAX_FAVORITES, mergeData, parseJson } from './account-data'
import {
  cleanAccountsFile, createAccount, identifiersOf, identityOf, patchAccount, sameSource, secretsOf, toPublicAccount, withoutSecrets,
  type AccountsFile, type StoredAccount,
} from './accounts'
import type { ManagedCatalogCache } from './catalog-cache'
import type { KeyValueArea } from './key-value'
import { claimGroups, isFromProvider, mergeGroups, readGroups, writeGroups } from './legacy'
import { cleanPreferences } from './preferences'
import {
  compactV1, readV1, readV1Session, V1_FAVORITES, V1_FOLDERS, V1_HISTORY, V1_KEYS, V1_SESSION, type LegacyGroup,
} from './v1-reader'

const ACCOUNTS = 'zkplayer.accounts'
const PREFERENCES = 'zkplayer.prefs'
const LEGACY = 'zkplayer.legacy'
const dataKey = (accountId: string) => `zkplayer.data.${accountId}`

const EXPORT_APP = 'zkplayer'
const MAX_IMPORT_BYTES = 5 * 1024 * 1024

export interface AppStorageDependencies {
  /** localStorage: remembered accounts. */
  local: KeyValueArea
  /** sessionStorage: secrets, and new accounts, of a sign-in that must not be remembered. */
  session: KeyValueArea
  catalogs: Pick<ManagedCatalogCache, 'delete'>
  now: () => number
  createId: () => string
}

export interface ManagedAppStorage extends AppStorage {
  /**
   * Takes over the data of version 1. Safe to run at every start: old keys are only removed
   * once the new ones have been read back, and what was already taken over is merged.
   * Returns false while old keys remain.
   */
  migrate(): boolean
  /** Whether the catalog of this account may be written to disk. */
  mayKeepCatalog(accountId: string): boolean
}

export function createAppStorage({ local, session, catalogs, now, createId }: AppStorageDependencies): ManagedAppStorage {
  /** Longer lists come from version 1 or an import: they stop growing, but are never cut. */
  const favoriteCounts = new Map<string, number>()

  const readAccounts = (area: KeyValueArea) => cleanAccountsFile(parseJson(area.read(ACCOUNTS)), area === local)
  const writeAccounts = (area: KeyValueArea, file: AccountsFile) =>
    area.write(ACCOUNTS, JSON.stringify({ schema: 2, ...file }))

  function listStored(): StoredAccount[] {
    const current = readAccounts(session).accounts
    const isCurrent = (id: string) => current.some((account) => account.id === id)
    return [...readAccounts(local).accounts.filter((account) => !isCurrent(account.id)), ...current]
  }

  const findStored = (id: string) => listStored().find((account) => account.id === id)
  const findSame = (account: StoredAccount) => listStored().find((known) => sameSource(known, account))

  function activeId(): string | null {
    return readAccounts(session).activeId ?? readAccounts(local).activeId
  }

  function putAccount(area: KeyValueArea, account: StoredAccount): boolean {
    const file = readAccounts(area)
    const index = file.accounts.findIndex((known) => known.id === account.id)
    if (index < 0) file.accounts.push(account)
    else file.accounts[index] = account
    return writeAccounts(area, file)
  }

  function dropAccount(area: KeyValueArea, id: string) {
    const file = readAccounts(area)
    if (!file.accounts.some((account) => account.id === id)) return
    writeAccounts(area, {
      activeId: file.activeId === id ? null : file.activeId,
      accounts: file.accounts.filter((account) => account.id !== id),
    })
  }

  const isRemembered = (id: string) => readAccounts(local).accounts.some((account) => account.id === id)

  /** Data of a remembered account stays on disk even when the current sign-in is private. */
  const dataArea = (id: string) => (isRemembered(id) ? local : session)

  function loadData(id: string): AccountData {
    const account = findStored(id)
    const data = cleanData(
      parseJson(dataArea(id).read(dataKey(id)) ?? session.read(dataKey(id))),
      account ? secretsOf(account) : [],
    )
    favoriteCounts.set(id, data.favorites.length)
    return data
  }

  function writeData(account: StoredAccount, data: AccountData, maxFavorites: number): boolean {
    const clean = limitData(cleanData(data, secretsOf(account)), maxFavorites)
    favoriteCounts.set(account.id, clean.favorites.length)
    return dataArea(account.id).write(dataKey(account.id), JSON.stringify(clean))
  }

  function storeAccount(account: StoredAccount) {
    if (account.remember) {
      const privateData = isRemembered(account.id) ? null : session.read(dataKey(account.id))
      const saved = (privateData === null || local.write(dataKey(account.id), privateData)) && putAccount(local, account)
      // The private copy is the only durable one until both writes succeed.
      if (!saved) return
      const wasActive = readAccounts(session).activeId === account.id
      dropAccount(session, account.id)
      session.remove(dataKey(account.id))
      if (wasActive) writeAccounts(local, { ...readAccounts(local), activeId: account.id })
      return
    }
    putAccount(session, account)
    if (!isRemembered(account.id)) return
    const file = readAccounts(local)
    const wasActive = file.activeId === account.id
    writeAccounts(local, {
      activeId: wasActive ? null : file.activeId,
      accounts: file.accounts.map((known) => (known.id === account.id ? withoutSecrets({ ...account, remember: true }) : known)),
    })
    if (wasActive) writeAccounts(session, { ...readAccounts(session), activeId: account.id })
    void catalogs.delete(account.id)
  }

  /** Data of version 1 that was waiting for this account. */
  function claimLegacy(account: StoredAccount) {
    const claim = claimGroups(account, readGroups(local.read(LEGACY)))
    if (!claim) return
    const saved = writeData(account, mergeData(loadData(account.id), claim.data), Infinity)
    // A private session disappears with its tab: it receives a copy.
    if (saved && isRemembered(account.id)) saveGroups(claim.rest)
  }

  function saveGroups(groups: LegacyGroup[]): boolean {
    if (groups.length > 0) return local.write(LEGACY, writeGroups(groups))
    local.remove(LEGACY)
    return true
  }

  const hasV1 = () => V1_KEYS.some((key) => local.readPersisted(key) !== null)

  function takeOverV1(): boolean {
    const v1 = readV1((key) => local.readPersisted(key))
    const file = readAccounts(local)
    let signedIn: StoredAccount | undefined
    if (v1.session) {
      const fresh = createAccount(v1.session, { id: createId(), createdAt: now(), remember: true })
      const index = file.accounts.findIndex((account) => sameSource(account, fresh))
      if (index >= 0) {
        // Only fills what is missing: the current account may be more recent.
        signedIn = { ...fresh, ...file.accounts[index] } as StoredAccount
        file.accounts[index] = signedIn
      } else {
        // Two tabs restored together run this at the same time: both must pick the same id.
        const id = hashText(identityOf(fresh) ?? fresh.id)
        signedIn = file.accounts.some((account) => account.id === id) ? fresh : { ...fresh, id }
        file.accounts.push(signedIn)
      }
      file.activeId ??= signedIn.id
    }

    let waiting = mergeGroups(readGroups(local.read(LEGACY)), v1.groups)
    const preferred = [signedIn?.id, file.activeId]
    const candidates = [...file.accounts].sort((a, b) => rank(a) - rank(b))
    function rank(account: StoredAccount): number {
      const index = preferred.indexOf(account.id)
      return index < 0 ? preferred.length : index
    }

    let saved = file.accounts.length === 0 || writeAccounts(local, file)
    for (const account of candidates) {
      const claim = claimGroups(account, waiting)
      if (!claim) continue
      waiting = claim.rest
      saved = writeData(account, mergeData(loadData(account.id), claim.data), Infinity) && saved
    }
    saved = saveGroups(waiting) && saved
    if (v1.preferences && local.readPersisted(PREFERENCES) === null) {
      saved = savePreferences(cleanPreferences(parseJson(local.read(PREFERENCES)) ?? v1.preferences)) && saved
    }
    return saved
  }

  function shrinkV1(options: { hidePasswords: boolean }) {
    for (const key of [V1_HISTORY, V1_FAVORITES, V1_FOLDERS]) {
      const text = local.readPersisted(key)
      if (!text) continue
      const compact = compactV1(key, text, options)
      if (compact.length < text.length || options.hidePasswords) local.write(key, compact)
    }
  }

  function migrate(): boolean {
    if (!hasV1()) return true
    if (!takeOverV1()) {
      shrinkV1({ hidePasswords: false })
      if (!takeOverV1()) return false
    }
    for (const key of V1_KEYS) local.remove(key)
    return !hasV1()
  }

  /** While version 1 data cannot be converted, its session would sign the account in again at the next start. */
  function dropV1Session(account: StoredAccount) {
    const draft = readV1Session(local.readPersisted(V1_SESSION))
    if (!draft) return
    try {
      if (!sameSource(createAccount(draft, account), account)) return
    } catch {
      // Unusable address: nobody can sign in with it.
    }
    local.remove(V1_SESSION)
  }

  function savePreferences(preferences: Preferences): boolean {
    return local.write(PREFERENCES, JSON.stringify(cleanPreferences(preferences)))
  }

  function requireAccount(id: string): StoredAccount {
    const account = findStored(id)
    if (!account) throw new AppError('unknown', 'account not found')
    return account
  }

  return {
    migrate,
    mayKeepCatalog(id) {
      const account = findStored(id)
      return account !== undefined && account.remember && (account.kind === 'xtream' || account.url !== undefined)
    },
    listAccounts: () => listStored().map(toPublicAccount),
    getActiveAccount() {
      const id = activeId()
      const account = id === null ? undefined : findStored(id)
      return account ? toPublicAccount(account) : null
    },
    saveAccount(draft: AccountDraft, { remember }): Account {
      const fresh = createAccount(draft, { id: createId(), createdAt: now(), remember })
      const known = findSame(fresh)
      const account = known ? { ...patchAccount(known, draft), remember } : fresh
      storeAccount(account)
      claimLegacy(account)
      return toPublicAccount(account)
    },
    findAccount(draft) {
      const known = findSame(createAccount(draft, { id: '', createdAt: 0, remember: false }))
      return known ? toPublicAccount(known) : null
    },
    updateAccount(id, patch) {
      const known = requireAccount(id)
      const account = patchAccount(known, patch)
      storeAccount(account)
      const urlChanged = known.kind === 'm3u' && account.kind === 'm3u' && known.url !== account.url
      if (urlChanged || !sameSource(known, account)) void catalogs.delete(id)
      claimLegacy(account)
      return toPublicAccount(account)
    },
    setActiveAccount(id) {
      const isPrivate = readAccounts(session).accounts.some((account) => account.id === id)
      const file = readAccounts(session)
      const next = isPrivate ? id : null
      if (file.activeId !== next) writeAccounts(session, { ...file, activeId: next })
      if (!isPrivate) writeAccounts(local, { ...readAccounts(local), activeId: id })
    },
    forgetSecrets(id) {
      migrate()
      const known = findStored(id)
      if (!known) return
      for (const area of [local, session]) {
        const account = readAccounts(area).accounts.find((entry) => entry.id === id)
        if (account) putAccount(area, withoutSecrets(account))
      }
      // The addresses inside a playlist catalog hold the password too.
      if (known.kind === 'm3u') void catalogs.delete(id)
      if (!hasV1()) return
      dropV1Session(known)
      shrinkV1({ hidePasswords: true })
    },
    async deleteAccount(id) {
      const account = findStored(id)
      if (account) dropV1Session(account)
      dropAccount(local, id)
      dropAccount(session, id)
      local.remove(dataKey(id))
      session.remove(dataKey(id))
      favoriteCounts.delete(id)
      // What is left of version 1 may belong to this account: sort it before removing its share.
      if (!migrate()) shrinkV1({ hidePasswords: true })
      const groups = readGroups(local.read(LEGACY))
      const kept = account ? groups.filter((group) => !isFromProvider(account, group)) : groups
      if (kept.length < groups.length) saveGroups(kept)
      await catalogs.delete(id)
    },
    loadData,
    saveData(id, data) {
      const account = findStored(id)
      // A late write must not bring back the data of a deleted account.
      if (!account) return false
      const current = favoriteCounts.get(id) ?? loadData(id).favorites.length
      return writeData(account, data, Math.max(MAX_FAVORITES, current))
    },
    loadPreferences: () => cleanPreferences(parseJson(local.read(PREFERENCES))),
    savePreferences,
    exportData(id) {
      const account = findStored(id)
      // Pictures often come from the server of the provider: their address would give it away.
      const data = account ? cleanData(loadData(id), [...secretsOf(account), ...identifiersOf(account)]) : emptyData()
      return JSON.stringify({ app: EXPORT_APP, schema: 2, exportedAt: new Date(now()).toISOString(), data })
    },
    importData(id, json) {
      const account = requireAccount(id)
      if (json.length > MAX_IMPORT_BYTES || new TextEncoder().encode(json).length > MAX_IMPORT_BYTES) {
        throw new AppError('unknown', 'import larger than 5 MB')
      }
      const file = parseJson(json)
      if (!isFields(file) || file.app !== EXPORT_APP || file.schema !== 2 || !isFields(file.data)) {
        throw new AppError('unknown', 'not a ZkPlayer export')
      }
      writeData(account, mergeData(loadData(id), cleanData(file.data)), Infinity)
      return loadData(id)
    },
  }
}
