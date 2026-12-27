import { AppError, type Account, type AccountDraft, type AccountStatus, type CatalogSection, type SectionKind } from '@/contracts'
import { parsePlaylistUrl, parseServerAddress, parseXtreamLink, type XtreamDraft } from '@/domain/connection-input'
import { playlistPathAccess } from '@/domain/ids'
import { accountSecrets } from '@/domain/images'
import { hostOf, providerOf } from '@/storage/accounts'
import { createCatalogWorker, type CatalogWorker } from '@/workers/catalog-client'
import { findServer, isCancelled, type FetchBytes } from './xtream'

type PlaylistAccount = Extract<Account, { kind: 'm3u' }>
type PlaylistDraft = Extract<AccountDraft, { kind: 'm3u' }>

export interface LoadedPlaylist {
  /** Holds the same sections, ready to be searched. */
  worker: CatalogWorker
  sections: Record<SectionKind, CatalogSection>
}

/** What a working connection gives. */
export interface Connection {
  /** What to save: complete address, and the kind of account that did work. */
  draft: AccountDraft
  status: AccountStatus | null
  /** Already downloaded for a playlist account, which has no other way to be checked. */
  playlist: LoadedPlaylist | null
}

export async function loadPlaylist(fetchBytes: FetchBytes, url: string, signal: AbortSignal): Promise<LoadedPlaylist> {
  const bytes = await fetchBytes(url, { signal })
  if (signal.aborted) throw new AppError('cancelled')
  const worker = createCatalogWorker()
  signal.addEventListener('abort', worker.dispose, { once: true })
  try {
    return { worker, sections: await worker.parsePlaylist(bytes, accountSecrets({ kind: 'm3u', url })) }
  } catch (error) {
    worker.dispose()
    throw error
  } finally {
    signal.removeEventListener('abort', worker.dispose)
  }
}

export interface KnownAccounts {
  accounts: readonly Account[]
  /** The one these details belong to, even signed out. */
  findAccount(draft: AccountDraft): Account | null
}

/** Opens what the user typed or pasted. */
export async function connect(
  fetchBytes: FetchBytes,
  draft: AccountDraft,
  { signal, ...remembered }: KnownAccounts & { signal: AbortSignal },
): Promise<Connection> {
  const asPlaylist = (known?: PlaylistAccount) => (draft.kind === 'm3u' ? draft : toPlaylist(draft, known))
  const xtream = draft.kind === 'xtream' ? draft : parseXtreamLink(draft.url)
  if (!xtream) return openPlaylist(fetchBytes, asPlaylist(), signal)

  const known = findKnownPlaylist(xtream, remembered)
  if (known) return openPlaylist(fetchBytes, asPlaylist(known), signal)

  try {
    return await openXtream(fetchBytes, { ...xtream, label: draft.label }, signal)
  } catch (error) {
    // The server is there, but its API is closed: the playlist may still be open.
    if (!(error instanceof AppError) || (error.code !== 'http' && error.code !== 'not_iptv')) throw error
    try {
      return await openPlaylist(fetchBytes, asPlaylist(), signal)
    } catch (playlistError) {
      throw isCancelled(playlistError) || draft.kind === 'm3u' ? playlistError : explainRefusal(error)
    }
  }
}

/** Opens a saved account again, possibly with another address or password. The kind of account never changes. */
export async function reconnect(
  fetchBytes: FetchBytes,
  account: Account,
  draft: AccountDraft,
  signal: AbortSignal,
): Promise<Connection> {
  if (account.kind === 'm3u') {
    return openPlaylist(fetchBytes, draft.kind === 'm3u' ? draft : toPlaylist(draft, account), signal)
  }
  const xtream = draft.kind === 'xtream' ? draft : parseXtreamLink(draft.url)
  if (!xtream) throw new AppError('invalid_url')
  try {
    return await openXtream(fetchBytes, { ...xtream, label: draft.label }, signal)
  } catch (error) {
    throw explainRefusal(error)
  }
}

async function openXtream(fetchBytes: FetchBytes, draft: XtreamDraft, signal: AbortSignal): Promise<Connection> {
  const address = parseServerAddress(draft.server)
  if (!address) throw new AppError('invalid_url')
  const username = draft.username.trim()
  const { server, status } = await findServer(fetchBytes, { server: address, username, password: draft.password }, signal)
  return { draft: { ...draft, server, username }, status, playlist: null }
}

async function openPlaylist(fetchBytes: FetchBytes, draft: PlaylistDraft, signal: AbortSignal): Promise<Connection> {
  const url = parsePlaylistUrl(draft.url)
  if (!url) throw new AppError('invalid_url')
  try {
    return { draft: { ...draft, url }, status: null, playlist: await loadPlaylist(fetchBytes, url, signal) }
  } catch (error) {
    throw explainRefusal(error)
  }
}

/** While connecting, the HTTP status says what is wrong with what was typed. */
export function explainRefusal(error: unknown): unknown {
  if (!(error instanceof AppError) || error.code !== 'http') return error
  if (error.status === 401 || error.status === 403) return new AppError('bad_credentials', error.detail, error.status)
  if (error.status === 404) return new AppError('not_iptv', error.detail, error.status)
  return error
}

/** A remembered playlist of the same subscription: its favorites are tied to the ids of the playlist. */
function findKnownPlaylist(draft: XtreamDraft, { accounts, findAccount }: KnownAccounts): PlaylistAccount | null {
  const { server, username } = draft
  const address = parseServerAddress(server)
  if (!address) return null
  const host = hostOf(new URL(withScheme(address)))
  const isSame = (account: Account) => {
    const provider = providerOf(account)
    return provider?.host === host && provider.username === username.trim()
  }
  if (accounts.some((account) => account.kind === 'xtream' && isSame(account))) return null

  // Once signed out, a playlist account no longer says whose it was: only the storage can tell.
  const known = accounts.find(isSame) ?? findAccount(toPlaylist(draft))
  return known?.kind === 'm3u' ? known : null
}

/** The playlist address that every Xtream server offers, or the one of `known` with the new credentials. */
function toPlaylist({ server, username, password, label }: XtreamDraft, known?: PlaylistAccount): PlaylistDraft {
  const address = parseServerAddress(server)
  if (!address) throw new AppError('invalid_url')
  const base = withScheme(address, known && new URL(known.origin).protocol)
  if (known?.url && playlistPathAccess(known.url)) {
    const access = [username.trim(), password].map(encodeURIComponent).join('/')
    const path = new URL(known.url).pathname.replace(/\/playlist\/[^/]+\/[^/]+\//i, () => `/playlist/${access}/`)
    return { kind: 'm3u', url: new URL(path, base).href, ...(label ? { label } : {}) }
  }
  let url = new URL(`${base}/get.php?type=m3u_plus&output=ts`)
  if (known?.url && new URL(known.url).searchParams.has('username')) {
    const previous = new URL(known.url)
    url = new URL(previous.pathname + previous.search, base)
  }
  url.searchParams.set('username', username.trim())
  url.searchParams.set('password', password)
  return { kind: 'm3u', url: url.href, ...(label ? { label } : {}) }
}

const withScheme = (address: string, protocol = 'http:') => (/^https?:\/\//i.test(address) ? address : `${protocol}//${address}`)
