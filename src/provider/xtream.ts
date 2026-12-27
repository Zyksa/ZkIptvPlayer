import { AppError, type AccountStatus, type EpgProgram, type MovieDetail, type Platform, type SectionKind, type SeriesDetail } from '@/contracts'
import { accountSecrets } from '@/domain/images'
import { parseAccountStatus, parseJson, parseMovieDetail, parseSeriesDetail, parseShortEpg } from '@/domain/xtream-schema'

export type FetchBytes = Platform['fetchBytes']

/** Shared by accounts and drafts. Without a password, the account is signed out. */
export interface XtreamAccess { server: string; username: string; password?: string }

const HTTPS_TRIAL_MS = 5_000
const EPG_LIMIT = '4'

const LISTS: Record<SectionKind, { categories: string; streams: string }> = {
  live: { categories: 'get_live_categories', streams: 'get_live_streams' },
  movie: { categories: 'get_vod_categories', streams: 'get_vod_streams' },
  series: { categories: 'get_series_categories', streams: 'get_series' },
}

const hasScheme = (server: string) => /^https?:\/\//i.test(server)

function apiUrl({ server, username, password }: XtreamAccess, parameters: Record<string, string> = {}): string {
  if (!password) throw new AppError('bad_credentials')
  const query = new URLSearchParams({ username, password, ...parameters })
  return `${server}/player_api.php?${query}`
}

async function fetchJson(fetchBytes: FetchBytes, url: string, signal?: AbortSignal): Promise<unknown> {
  return parseJson(new TextDecoder().decode(await fetchBytes(url, { signal })))
}

/** Rejects with `bad_credentials`, `expired`, `disabled` or `not_iptv` when the account cannot be used. */
export async function fetchAccountStatus(fetchBytes: FetchBytes, access: XtreamAccess, signal?: AbortSignal): Promise<AccountStatus> {
  return parseAccountStatus(await fetchJson(fetchBytes, apiUrl(access), signal))
}

/** Checks the account and completes an address given without http:// or https://. */
export async function findServer(
  fetchBytes: FetchBytes,
  access: XtreamAccess,
  signal: AbortSignal,
): Promise<{ server: string; status: AccountStatus }> {
  const attempt = async (server: string, attemptSignal: AbortSignal) =>
    ({ server, status: await fetchAccountStatus(fetchBytes, { ...access, server }, attemptSignal) })
  if (hasScheme(access.server)) return attempt(access.server, signal)

  let secureError: unknown
  try {
    return await attempt(`https://${access.server}`, AbortSignal.any([signal, AbortSignal.timeout(HTTPS_TRIAL_MS)]))
  } catch (error) {
    if (signal.aborted || isRefusal(error)) throw error
    secureError = error
  }
  try {
    return await attempt(`http://${access.server}`, signal)
  } catch (error) {
    // When only https answered, even badly, its answer says more than the silence of http.
    throw isSilence(error) && !isSilence(secureError) && !isCancelled(secureError) ? secureError : error
  }
}

const codeOf = (error: unknown) => (error instanceof AppError ? error.code : null)
export const isCancelled = (error: unknown) => codeOf(error) === 'cancelled'
const isSilence = (error: unknown) => ['unreachable', 'timeout'].includes(codeOf(error) ?? '')
/** The server knows the answer, and it is no: trying again is pointless. */
export const isRefusal = (error: unknown) => ['bad_credentials', 'expired', 'disabled'].includes(codeOf(error) ?? '')

/** Both lists of a section, unread. `categories` is null when only the folders could not be had. */
export async function fetchSection(
  fetchBytes: FetchBytes,
  access: XtreamAccess,
  kind: SectionKind,
  signal: AbortSignal,
): Promise<{ categories: ArrayBuffer | null; streams: ArrayBuffer }> {
  const failure = new AbortController()
  const options = { signal: AbortSignal.any([signal, failure.signal]) }
  try {
    const [categories, streams] = await Promise.all([
      fetchBytes(apiUrl(access, { action: LISTS[kind].categories }), options).catch((error: unknown) => {
        if (options.signal.aborted || isRefusal(error)) throw error
        return null
      }),
      fetchBytes(apiUrl(access, { action: LISTS[kind].streams }), options),
    ])
    return { categories, streams }
  } catch (error) {
    failure.abort()
    throw error
  }
}

export async function fetchMovieDetail(fetchBytes: FetchBytes, access: XtreamAccess, id: string, signal?: AbortSignal): Promise<MovieDetail> {
  const data = await fetchJson(fetchBytes, apiUrl(access, { action: 'get_vod_info', vod_id: id }), signal)
  return parseMovieDetail(data, accountSecrets({ kind: 'xtream', ...access }))
}

export async function fetchSeriesDetail(fetchBytes: FetchBytes, access: XtreamAccess, id: string, signal?: AbortSignal): Promise<SeriesDetail> {
  const data = await fetchJson(fetchBytes, apiUrl(access, { action: 'get_series_info', series_id: id }), signal)
  return parseSeriesDetail(data, accountSecrets({ kind: 'xtream', ...access }))
}

/** The program on air and the next ones. */
export async function fetchShortEpg(fetchBytes: FetchBytes, access: XtreamAccess, channelId: string, signal?: AbortSignal): Promise<EpgProgram[]> {
  return parseShortEpg(await fetchJson(fetchBytes, apiUrl(access, { action: 'get_short_epg', stream_id: channelId, limit: EPG_LIMIT }), signal))
}
