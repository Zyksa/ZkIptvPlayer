import {
  AppError,
  type AccountStatus, type CatalogEpisode, type CatalogItem, type EpgProgram, type MediaDetailBase,
  type MovieDetail, type SeriesDetail,
} from '@/contracts'
import { parseDuration } from './duration'
import { containsSecret } from './images'
import { cleanEpisodeTitle } from './media'
import { addCategory } from './section'
import { cleanLine, decodeEntities, webUrl, yearInTitle } from './text'

// Everything here comes from an unknown server: known fields are copied one by one, after a check of
// their type and length. `secrets` (see `accountSecrets`) keeps the credentials out of image addresses.

type Fields = Record<string, unknown>
type Secrets = readonly string[]

/** Reads an answer. A web page or a truncated text is not an IPTV answer. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new AppError('not_iptv', 'invalid JSON')
  }
}

/** Throws `bad_credentials`, `expired`, `disabled` or `not_iptv` when the account cannot be used. */
export function parseAccountStatus(data: unknown): AccountStatus {
  if (!isFields(data) || !('user_info' in data)) throw new AppError('not_iptv', 'no user_info')
  const info = fieldsOf(data.user_info)
  const status = lineOf(info.status, 40).toLowerCase()
  if (status === 'expired') throw new AppError('expired')
  if (status === 'banned' || status === 'disabled') throw new AppError('disabled')
  const accepted = info.auth === undefined ? status !== '' : info.auth === true || numberOf(info.auth) === 1
  if (!accepted) throw new AppError('bad_credentials')

  const maxConnections = countOf(info.max_connections)
  const activeConnections = countOf(info.active_cons)
  return {
    status: status === 'active' ? 'active' : 'unknown',
    expiresAt: timestampOf(info.exp_date) ?? null,
    ...(maxConnections !== undefined ? { maxConnections } : {}),
    ...(activeConnections !== undefined ? { activeConnections } : {}),
  }
}

export function parseCategories(data: unknown): { id: string; name: string }[] {
  return listOf(data).flatMap((entry) => {
    const id = idOf(entry.category_id)
    return id ? [{ id, name: lineOf(entry.category_name) || 'Sans nom' }] : []
  })
}

export function parseLiveStreams(data: unknown, secrets: Secrets): CatalogItem[] {
  return itemsOf(data, 'stream_id', (entry, id) => {
    const number = countOf(entry.num)
    const epgId = lineOf(entry.epg_channel_id)
    return {
      ...baseItem(entry, id, 'live', entry.stream_icon, entry.added, secrets),
      ...(number !== undefined ? { number } : {}),
      ...(epgId ? { epgId } : {}),
    }
  })
}

export function parseMovies(data: unknown, secrets: Secrets): CatalogItem[] {
  return itemsOf(data, 'stream_id', (entry, id) => {
    const item = baseItem(entry, id, 'movie', entry.stream_icon, entry.added, secrets)
    return { ...item, ...compact({ rating: ratingOf(entry.rating), year: yearOf(entry.year) ?? yearInTitle(item.title), ext: extensionOf(entry.container_extension) }) }
  })
}

export function parseSeriesList(data: unknown, secrets: Secrets): CatalogItem[] {
  return itemsOf(data, 'series_id', (entry, id) => {
    const item = baseItem(entry, id, 'series', entry.cover, entry.last_modified ?? entry.added, secrets)
    const year = yearOf(entry.year) ?? releaseYearOf(entry) ?? yearInTitle(item.title)
    return { ...item, ...compact({ rating: ratingOf(entry.rating), year }) }
  })
}

/** An unknown film gives an empty object: some panels answer `info: []`. */
export function parseMovieDetail(data: unknown, secrets: Secrets): MovieDetail {
  const answer = answerOf(data)
  const info = fieldsOf(answer.info)
  return {
    ...detailBase(info, info.movie_image ?? info.cover_big, secrets),
    ...compact({
      durationSec: durationOf(info),
      ext: extensionOf(fieldsOf(answer.movie_data).container_extension),
      videoCodec: optionalLine(fieldsOf(info.video).codec_name, 40),
      audioCodec: optionalLine(fieldsOf(info.audio).codec_name, 40),
    }),
  }
}

export function parseSeriesDetail(data: unknown, secrets: Secrets): SeriesDetail {
  const answer = answerOf(data)
  const info = fieldsOf(answer.info)
  const seriesTitle = lineOf(info.name)

  // `episodes` is an object keyed by season. PHP turns it into an array when the seasons start at 0.
  const seasons = new Map<number, CatalogEpisode[]>()
  const known = new Set<string>()
  for (const [key, entries] of Object.entries(isObject(answer.episodes) ? answer.episodes : {})) {
    if (!Array.isArray(entries)) continue
    entries.forEach((entry: unknown, index) => {
      if (!isFields(entry)) return
      const id = idOf(entry.id)
      if (!id || known.has(id)) return
      known.add(id)
      const season = countOf(entry.season) ?? countOf(key) ?? 1
      const number = countOf(entry.episode_num) ?? index + 1
      const details = fieldsOf(entry.info)
      const list = seasons.get(season) ?? []
      seasons.set(season, list)
      list.push({
        id,
        season,
        number,
        title: cleanEpisodeTitle(lineOf(entry.title), number, seriesTitle),
        ...compact({
          ext: extensionOf(entry.container_extension),
          durationSec: durationOf(details),
          plot: optionalText(details.plot),
          image: imageOf(details.movie_image, secrets),
        }),
      })
    })
  }

  const names = new Map<number, string>()
  for (const entry of Array.isArray(answer.seasons) ? answer.seasons : []) {
    const season = fieldsOf(entry)
    const number = countOf(season.season_number)
    const name = lineOf(season.name)
    // "Season 2" says nothing more than the number, and not always in French.
    if (number !== undefined && name && !/^(?:saison|season|s)?\s*\d+$/i.test(name)) names.set(number, name)
  }

  return {
    ...detailBase(info, info.cover, secrets),
    seasons: [...seasons]
      .sort(([a], [b]) => a - b)
      .map(([number, episodes]) => ({
        number,
        ...compact({ name: names.get(number) }),
        episodes: episodes.sort((a, b) => a.number - b.number),
      })),
  }
}

/** Programs in order, with times in Unix seconds. Texts arrive in base64. */
export function parseShortEpg(data: unknown): EpgProgram[] {
  const listings = answerOf(data).epg_listings
  if (!Array.isArray(listings)) return []
  return listings
    .flatMap((listing: unknown): EpgProgram[] => {
      const entry = fieldsOf(listing)
      const title = cleanLine(decodeBase64(entry.title))
      const startsAt = timestampOf(entry.start_timestamp)
      const endsAt = timestampOf(entry.stop_timestamp)
      if (!title || !startsAt || !endsAt || endsAt <= startsAt) return []
      const description = optionalText(decodeBase64(entry.description))
      return [{ title, startsAt, endsAt, ...(description ? { description } : {}) }]
    })
    .sort((a, b) => a.startsAt - b.startsAt)
}

// ---------------------------------------------------------------- shared parts

function itemsOf(data: unknown, idField: string, build: (entry: Fields, id: string) => CatalogItem): CatalogItem[] {
  const known = new Map<string, CatalogItem>()
  for (const entry of listOf(data)) {
    const id = idOf(entry[idField])
    if (!id) continue
    let item = known.get(id)
    if (!item) {
      item = build(entry, id)
      known.set(id, item)
    }
    // A content in several folders lists them in `category_ids`, or is repeated once per folder.
    addCategory(item, idOf(entry.category_id) ?? '')
    if (Array.isArray(entry.category_ids)) for (const other of entry.category_ids) addCategory(item, idOf(other) ?? '')
  }
  return [...known.values()]
}

function baseItem(entry: Fields, id: string, kind: CatalogItem['kind'], image: unknown, added: unknown, secrets: Secrets): CatalogItem {
  const poster = imageOf(image, secrets)
  const addedAt = timestampOf(added)
  return {
    id,
    kind,
    title: lineOf(entry.name) || 'Sans titre',
    categoryId: idOf(entry.category_id) ?? '',
    ...(poster ? { poster } : {}),
    ...(addedAt ? { addedAt } : {}),
  }
}

function detailBase(info: Fields, poster: unknown, secrets: Secrets): MediaDetailBase {
  return compact({
    plot: optionalText(info.plot) ?? optionalText(info.description),
    genre: optionalLine(info.genre),
    director: optionalLine(info.director),
    cast: optionalLine(info.cast, 2_000) ?? optionalLine(info.actors, 2_000),
    releaseDate: releaseDatesOf(info).find(isRealDate),
    year: yearOf(info.year) ?? releaseYearOf(info),
    rating: ratingOf(info.rating),
    poster: imageOf(poster, secrets),
    backdrop: imageOf(Array.isArray(info.backdrop_path) ? info.backdrop_path[0] : info.backdrop_path, secrets),
  })
}

const releaseDatesOf = (info: Fields) => [info.releaseDate, info.releasedate, info.release_date].map((date) => lineOf(date, 40))
/** "2004-00-00" is no date, but it does tell the year. */
const releaseYearOf = (info: Fields) => releaseDatesOf(info).map(yearOf).find((year) => year !== undefined)

/** Not "0000-00-00", "N/A" nor "2004-02-31". A date in another form is kept as it is. */
function isRealDate(text: string): boolean {
  if (!/[1-9]/.test(text)) return false
  const exists = (year: string, month: string, day: string) => {
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
    return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === Number(month) - 1 && date.getUTCDate() === Number(day)
  }
  const [, year, month, day] = /^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(text) ?? []
  if (year) return exists(year, month, day)
  const [, first, second, last] = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?!\d)/.exec(text) ?? []
  return !last || exists(last, second, first) || exists(last, first, second)
}

const durationOf = (info: Fields) => {
  const text = info.duration
  return parseDuration(numberOf(info.duration_secs)) ?? (typeof text === 'string' || typeof text === 'number' ? parseDuration(String(text)) : undefined)
}

function listOf(data: unknown): Fields[] {
  if (Array.isArray(data)) return data.filter(isFields)
  // A refused account gets its status in answer to any request: say so rather than "not an IPTV server".
  // From a working account, it means that the server has nothing of this kind.
  if (isFields(data) && 'user_info' in data) {
    parseAccountStatus(data)
    return []
  }
  throw new AppError('not_iptv', 'not a list')
}

/** The body of a detail request. An empty array stands for an empty object in PHP. */
function answerOf(data: unknown): Fields {
  if (!isObject(data)) throw new AppError('not_iptv', 'not an object')
  return fieldsOf(data)
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null
const isFields = (value: unknown): value is Fields => isObject(value) && !Array.isArray(value)
const fieldsOf = (value: unknown): Fields => (isFields(value) ? value : {})

/** The same object without its undefined fields. */
function compact<T extends object>(fields: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  const result: Partial<T> = {}
  for (const key in fields) if (fields[key] !== undefined) result[key] = fields[key]
  return result as { [K in keyof T]?: Exclude<T[K], undefined> }
}

function lineOf(value: unknown, max?: number): string {
  return typeof value === 'string' ? cleanLine(value, max) : typeof value === 'number' ? String(value) : ''
}

const optionalLine = (value: unknown, max?: number) => lineOf(value, max) || undefined

/** Longer text, which keeps its line breaks. */
const optionalText = (value: unknown) => (typeof value === 'string' && decodeEntities(value.slice(0, 5_000)).trim()) || undefined

/** Ids go into stream URLs and into media keys: neither "/" nor ":" is allowed. */
function idOf(value: unknown): string | undefined {
  const id = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : undefined
}

function numberOf(value: unknown): number | undefined {
  if (typeof value === 'string' && /^\s*-?\d{1,15}(?:[.,]\d+)?\s*$/.test(value)) return Number(value.replace(',', '.'))
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function countOf(value: unknown): number | undefined {
  const count = numberOf(value)
  return count !== undefined && Number.isInteger(count) && count >= 0 && count <= 1_000_000 ? count : undefined
}

function timestampOf(value: unknown): number | undefined {
  const seconds = numberOf(value)
  return seconds !== undefined && seconds > 0 && seconds < 1e11 ? Math.floor(seconds) : undefined
}

/** "N/A", "" and 0 all mean that nobody rated the content. */
function ratingOf(value: unknown): number | undefined {
  const rating = numberOf(value)
  return rating !== undefined && rating > 0 && rating <= 10 ? rating : undefined
}

function yearOf(value: unknown): number | undefined {
  const match = /(?<!\d)(?:19|20)\d\d(?!\d)/.exec(lineOf(value, 40))
  return match ? Number(match[0]) : undefined
}

function extensionOf(value: unknown): string | undefined {
  const ext = lineOf(value, 20).replace(/^\./, '').toLowerCase()
  return /^[a-z0-9]{1,6}$/.test(ext) ? ext : undefined
}

function imageOf(value: unknown, secrets: Secrets): string | undefined {
  const image = typeof value === 'string' ? webUrl(value) : undefined
  return image && !containsSecret(image, secrets) ? image : undefined
}

/** Some panels send plain text: "Film" is valid base64, but does not decode to readable text. */
function decodeBase64(value: unknown): string {
  if (typeof value !== 'string' || value.length > 100_000) return ''
  try {
    const bytes = Uint8Array.from(atob(value.trim()), (character) => character.charCodeAt(0))
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return /[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text) ? value : text
  } catch {
    return value
  }
}
