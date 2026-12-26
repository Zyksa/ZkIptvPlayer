import { AppError } from '@/contracts'
import type { Account, AccountDraft } from '@/contracts'
import { hashText, parseXtreamStreamUrl } from '@/domain/ids'
import { asCount, asText, isFields } from './account-data'

/** `identity` recognizes a playlist after a sign-out, when its URL is gone. It never leaves this folder. */
export type StoredAccount = Account & { identity?: string }

export interface AccountsFile {
  activeId: string | null
  accounts: StoredAccount[]
}

/** Who an account or a stream belongs to. The host carries no scheme and no default port. */
export interface Provider {
  host: string
  username: string
}

/** The same server answers on http and https, and version 1 assumed http when the scheme was missing. */
export function hostOf(url: URL): string {
  return url.port && url.port !== '80' && url.port !== '443' ? `${url.hostname}:${url.port}` : url.hostname
}

function parseAddress(input: string): URL {
  const text = input.trim()
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
  } catch {
    throw new AppError('invalid_url')
  }
  if (!text || !/^https?:$/.test(url.protocol)) throw new AppError('invalid_url')
  return url
}

export function normalizeServer(input: string): string {
  const url = parseAddress(input)
  if (url.username || url.password) throw new AppError('invalid_url')
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

export function normalizePlaylistUrl(input: string): { url: string; origin: string } {
  const url = parseAddress(input)
  return { url: url.href, origin: url.origin }
}

function playlistIdentity(playlistUrl: string): string {
  const url = new URL(playlistUrl)
  // Every customer of a provider shares the path "/get.php".
  return hashText(`${hostOf(url)}|${url.pathname}|${url.searchParams.get('username') ?? ''}`)
}

/** Undefined for a signed-out playlist whose address was never known. */
export function identityOf(account: StoredAccount): string | undefined {
  if (account.kind === 'xtream') return `${hostOf(new URL(account.server))}|${account.username}`
  return account.url ? playlistIdentity(account.url) : account.identity
}

export function sameSource(a: StoredAccount, b: StoredAccount): boolean {
  const identity = identityOf(a)
  return a.kind === b.kind && identity !== undefined && identity === identityOf(b)
}

/** null when nothing in a playlist address names the subscription. */
export function providerOf(account: Account): Provider | null {
  if (account.kind === 'xtream') return { host: hostOf(new URL(account.server)), username: account.username }
  if (!account.url) return null
  const url = new URL(account.url)
  const username = url.searchParams.get('username')
  return username ? { host: hostOf(url), username } : null
}

/** Values that must never appear next to the user's data. */
export function secretsOf(account: Account): string[] {
  if (account.kind === 'xtream') return account.password ? [account.password] : []
  if (!account.url) return []
  const url = new URL(account.url)
  const params = [...url.searchParams].filter(([name]) => /pass|pwd|token|key|auth|secret/i.test(name))
  return [decode(url.password), ...params.map(([, value]) => value)].filter(Boolean)
}

/** Server and login: not secret for their owner, but not to be found in a file that may be shared. */
export function identifiersOf(account: Account): string[] {
  const { hostname } = new URL(account.kind === 'xtream' ? account.server : account.origin)
  const username = providerOf(account)?.username
  return username ? [hostname, username] : [hostname]
}

export function withoutSecrets(account: StoredAccount): StoredAccount {
  if (account.kind === 'xtream') {
    const { password: _password, ...rest } = account
    return rest
  }
  const { url: _url, ...rest } = account
  return { ...rest, identity: identityOf(account) }
}

export function toPublicAccount(account: StoredAccount): Account {
  const { identity: _identity, ...rest } = account
  return rest
}

function defaultLabel(account: { kind: 'xtream'; server: string } | { kind: 'm3u' }): string {
  return account.kind === 'xtream' ? new URL(account.server).host : 'Ma playlist'
}

export function createAccount(
  draft: AccountDraft,
  base: { id: string; createdAt: number; remember: boolean },
): StoredAccount {
  const label = draft.label?.trim()
  if (draft.kind === 'xtream') {
    const server = normalizeServer(draft.server)
    return {
      ...base,
      kind: 'xtream',
      label: label || defaultLabel({ kind: 'xtream', server }),
      server,
      username: draft.username.trim(),
      password: draft.password,
    }
  }
  return { ...base, kind: 'm3u', label: label || defaultLabel({ kind: 'm3u' }), ...normalizePlaylistUrl(draft.url) }
}

/** Keeps the id, so the data stays attached when the server or the password changes. */
export function patchAccount(account: StoredAccount, patch: Partial<AccountDraft>): StoredAccount {
  if (patch.kind !== undefined && patch.kind !== account.kind) throw new AppError('unknown', 'account kind cannot change')
  const hadDefaultLabel = account.label === defaultLabel(account)
  const next = { ...account }
  if (next.kind === 'xtream') {
    const { server, username, password } = patch as Partial<Extract<AccountDraft, { kind: 'xtream' }>>
    if (server !== undefined) next.server = normalizeServer(server)
    if (username !== undefined) next.username = username.trim()
    if (password !== undefined) next.password = password
  } else {
    const { url } = patch as Partial<Extract<AccountDraft, { kind: 'm3u' }>>
    if (url !== undefined) Object.assign(next, normalizePlaylistUrl(url))
  }
  next.label = patch.label?.trim() || (hadDefaultLabel ? defaultLabel(next) : next.label)
  return next
}

function cleanAccount(value: unknown, remember: boolean): StoredAccount | null {
  if (!isFields(value)) return null
  const id = asText(value.id)
  if (!id) return null
  const base = { id, remember, createdAt: asCount(value.createdAt) }
  try {
    if (value.kind === 'xtream') {
      const username = asText(value.username)
      if (!username) return null
      const server = normalizeServer(asText(value.server))
      return {
        ...base,
        kind: 'xtream',
        label: asText(value.label) || defaultLabel({ kind: 'xtream', server }),
        server,
        username,
        ...(typeof value.password === 'string' && value.password ? { password: value.password } : {}),
      }
    }
    if (value.kind === 'm3u') {
      const identity = asText(value.identity)
      return {
        ...base,
        kind: 'm3u',
        label: asText(value.label) || defaultLabel({ kind: 'm3u' }),
        origin: parseAddress(asText(value.origin)).origin,
        ...(asText(value.url) ? { url: normalizePlaylistUrl(asText(value.url)).url } : {}),
        ...(identity ? { identity } : {}),
      }
    }
  } catch {
    // Unreadable address: the account cannot be used.
  }
  return null
}

export function cleanAccountsFile(value: unknown, remember: boolean): AccountsFile {
  const fields = isFields(value) ? value : {}
  const list = Array.isArray(fields.accounts) ? fields.accounts : []
  const accounts = list.map((account) => cleanAccount(account, remember)).filter((account) => account !== null)
  const activeId = accounts.some((account) => account.id === fields.activeId) ? String(fields.activeId) : null
  return { activeId, accounts }
}

export interface StreamAddress extends Provider {
  password: string
  kind: 'live' | 'movie' | 'series'
  id: string
  ext?: string
}

/**
 * Reads the Xtream address of a stream, including two forms that `parseXtreamStreamUrl`
 * refuses but version 1 could save: a server installed in a sub-folder, and an episode id that is not a number.
 */
export function readStreamAddress(input: string): StreamAddress | null {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return null
  }
  const segments = url.pathname.split('/').filter(Boolean)
  const password = decode(segments.at(-2) ?? '')
  const exact = parseXtreamStreamUrl(input)
  if (exact) {
    const { username, kind, id, ext } = exact
    return { host: hostOf(url), username: username.trim(), password, kind, id, ...(ext ? { ext } : {}) }
  }
  const [kind, username, , file] = segments.slice(-4)
  const parts = /^(.+)\.([a-z0-9]{1,6})$/i.exec(file ?? '')
  if (!parts || !/^https?:$/.test(url.protocol)) return null
  if (kind !== 'live' && kind !== 'movie' && kind !== 'series') return null
  return { host: hostOf(url), username: decode(username).trim(), password, kind, id: decode(parts[1]), ext: parts[2].toLowerCase() }
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
