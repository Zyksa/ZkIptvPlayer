import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { AppError, type Account, type AccountDraft, type AccountStatus, type SessionStore } from '@/contracts'
import { getPlatform } from '@/platform'
import { connect, reconnect, type Connection } from '@/provider/connect'
import { fetchAccountStatus, isRefusal } from '@/provider/xtream'
import { getStorage } from '@/storage'
import { useCatalogStore } from './catalog'
import { forgetOrphanQueues } from './play-queues'

/**
 * With `phase: 'signed_out'`, `account` is the account that could not be opened, to fill the form in again;
 * it is null after a sign-out. With `phase: 'ready'`, `error` is either a failed attempt to add or edit an
 * account, until `cancel()` or the next attempt, or an unreachable provider behind a catalog from the cache.
 */
export const useSessionStore = defineStore('session', () => {
  const catalog = useCatalogStore()

  const phase = ref<SessionStore['phase']>('starting')
  const account = shallowRef<Account | null>(null)
  const accounts = shallowRef<Account[]>([])
  const status = shallowRef<AccountStatus | null>(null)
  const attemptError = shallowRef<AppError | null>(null)
  const providerError = shallowRef<AppError | null>(null)
  const error = computed(() => attemptError.value ?? providerError.value)

  /** Whether an account is open. Stays true while another one is being added. */
  let isOpen = false
  /** What the user is waiting for. */
  let attempt: AbortController | null = null
  /** Checks of the open account that nobody waits for. */
  let background = new AbortController()
  let started: Promise<void> | null = null

  function beginAttempt(): AbortSignal {
    attempt?.abort()
    attempt = new AbortController()
    attemptError.value = null
    return attempt.signal
  }

  function closeAccount() {
    isOpen = false
    background.abort()
    background = new AbortController()
    providerError.value = null
    status.value = null
    catalog.close()
  }

  /** Nothing more to show: back to the form, filled in from `account`. */
  function leaveTo(cause: AppError | null) {
    closeAccount()
    attemptError.value = cause
    phase.value = 'signed_out'
  }

  /** The provider refuses the open account. Another one being added goes on. */
  function eject(cause: AppError) {
    if (phase.value === 'connecting') closeAccount()
    else leaveTo(cause)
  }

  /** An error of an attempt that was cancelled or replaced is nobody's business any more. */
  function failAttempt(cause: unknown, signal: AbortSignal): false {
    if (signal.aborted) return false
    const reason = cause instanceof AppError ? cause : new AppError('unknown')
    if (isOpen) {
      attemptError.value = reason
      phase.value = 'ready'
    } else leaveTo(reason)
    return false
  }

  function onUpdated(cause: AppError | null) {
    if (cause && isRefusal(cause)) eject(cause)
    else providerError.value = cause
  }

  /** Shows a verified account. */
  function enter(next: Account, { status: nextStatus, playlist }: Connection) {
    closeAccount()
    isOpen = true
    getStorage().storage.setActiveAccount(next.id)
    accounts.value = getStorage().storage.listAccounts()
    account.value = next
    status.value = nextStatus
    phase.value = 'ready'
    void catalog.open(next, { playlist, onUpdated }).then(() => {
      if (account.value === next) return catalog.refreshStale()
    })
  }

  /** Opens a saved account: from its cached catalog when there is one, whatever the state of its server. */
  async function openSaved(target: Account, waiting: 'starting' | 'connecting'): Promise<boolean> {
    const signal = beginAttempt()
    closeAccount()
    account.value = target
    const access = draftOf(target)
    if (!access) {
      phase.value = 'signed_out'
      return false
    }
    phase.value = waiting
    const hasCatalog = await catalog.open(target, { onUpdated })
    if (signal.aborted) return false
    if (hasCatalog) {
      isOpen = true
      getStorage().storage.setActiveAccount(target.id)
      phase.value = 'ready'
      void verify(target)
      return true
    }
    try {
      const connection = await reconnect(getPlatform().fetchBytes, target, access, signal)
      if (signal.aborted) return false
      enter(target, connection)
      return true
    } catch (cause) {
      return failAttempt(cause, signal)
    }
  }

  /** Checks the open account, then updates its catalog: only what is too old, unless `everything`. */
  async function verify(target: Account, { everything = false } = {}) {
    const { signal } = background
    if (target.kind === 'xtream') {
      try {
        const next = await fetchAccountStatus(getPlatform().fetchBytes, target, signal)
        if (signal.aborted) return
        status.value = next
        providerError.value = null
      } catch (cause) {
        if (signal.aborted) return
        const reason = cause instanceof AppError ? cause : new AppError('unknown')
        // A bare HTTP 403 is no refusal: this account did work, and busy servers answer that too.
        if (isRefusal(reason)) return eject(reason)
        providerError.value = reason
      }
    }
    await (everything ? catalog.refresh() : catalog.refreshStale())
  }

  /** Runs `open`, saves the account with `save`, and shows it. */
  async function attemptWith(
    signal: AbortSignal,
    open: () => Promise<Connection>,
    save: (draft: AccountDraft) => Account | Promise<Account>,
  ): Promise<boolean> {
    let connection: Connection | null = null
    try {
      connection = await open()
      if (signal.aborted) throw new AppError('cancelled')
      const saved = await save(connection.draft)
      // Signed out, or another account opened, during the write.
      if (signal.aborted && account.value?.id !== saved.id) throw new AppError('cancelled')
      enter(saved, connection)
      return true
    } catch (cause) {
      connection?.playlist?.worker.dispose()
      return failAttempt(cause, signal)
    }
  }

  function start(): Promise<void> {
    started ??= (async () => {
      const { storage } = getStorage()
      accounts.value = storage.listAccounts()
      const active = storage.getActiveAccount()
      if (active) await openSaved(active, 'starting')
      else phase.value = 'signed_out'
    })()
    return started
  }

  async function signIn(draft: AccountDraft, options: { remember: boolean }): Promise<boolean> {
    const { storage } = getStorage()
    const signal = beginAttempt()
    phase.value = 'connecting'
    return attemptWith(
      signal,
      () => connect(getPlatform().fetchBytes, draft, { accounts: storage.listAccounts(), findAccount: storage.findAccount, signal }),
      (verified) => storage.saveAccount(verified, options),
    )
  }

  async function editConnection(draft: AccountDraft): Promise<boolean> {
    const target = account.value
    if (!target) return false
    const { storage, catalogs } = getStorage()
    const signal = beginAttempt()
    // The open account stays on screen: its edition happens in the settings.
    if (!isOpen) phase.value = 'connecting'
    return attemptWith(
      signal,
      () => reconnect(getPlatform().fetchBytes, target, draft, signal),
      async (verified) => {
        const updated = storage.updateAccount(target.id, verified)
        // The old catalog must be gone before anyone looks for it, or writes the new one.
        if (hasOtherCatalog(target, updated)) await catalogs.delete(target.id)
        return updated
      },
    )
  }

  function cancel() {
    attempt?.abort()
    attempt = null
    attemptError.value = null
    if (isOpen) phase.value = 'ready'
    else leaveTo(null)
  }

  async function retry(): Promise<void> {
    const target = account.value
    if (!target) return
    if (isOpen) await verify(target, { everything: true })
    else await openSaved(target, 'connecting')
  }

  async function switchTo(accountId: string): Promise<boolean> {
    if (isOpen && account.value?.id === accountId) return true
    const target = getStorage().storage.listAccounts().find(({ id }) => id === accountId)
    return target ? openSaved(target, 'connecting') : false
  }

  async function signOut({ eraseData }: { eraseData: boolean }): Promise<void> {
    const { storage } = getStorage()
    const id = account.value?.id
    attempt?.abort()
    attempt = null
    account.value = null
    leaveTo(null)
    if (id !== undefined) {
      storage.setActiveAccount(null)
      const erased = eraseData ? storage.deleteAccount(id) : storage.forgetSecrets(id)
      accounts.value = storage.listAccounts()
      forgetOrphanQueues()
      await erased
    }
  }

  async function removeAccount(accountId: string): Promise<void> {
    if (account.value?.id === accountId) return signOut({ eraseData: true })
    const { storage } = getStorage()
    const erased = storage.deleteAccount(accountId)
    accounts.value = storage.listAccounts()
    forgetOrphanQueues()
    await erased
  }

  return {
    phase, account, accounts, status, error,
    start, signIn, cancel, retry, switchTo, signOut, editConnection, removeAccount,
  }
})

/** Null when the password or the playlist address was forgotten by a sign-out. */
function draftOf(account: Account): AccountDraft | null {
  if (account.kind === 'm3u') return account.url ? { kind: 'm3u', url: account.url } : null
  const { server, username, password } = account
  return password ? { kind: 'xtream', server, username, password } : null
}

function hasOtherCatalog(before: Account, after: Account): boolean {
  if (before.kind === 'm3u') return after.kind !== 'm3u' || before.url !== after.url
  return after.kind !== 'xtream' || before.server !== after.server || before.username !== after.username
}
