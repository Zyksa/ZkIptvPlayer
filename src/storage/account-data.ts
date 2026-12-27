import type {
  AccountData, CustomFolder, HistoryEntry, MediaKey, MediaKind, SavedMedia, SectionKind, WatchMark,
} from '@/contracts'
import { hashText, mediaKey } from '@/domain/ids'

/** Each kind has its own limit: opening channels must never make a series forget its last episode. */
const MAX_HISTORY = { live: 50, movie: 200, series: 2_000 }
const MAX_WATCHED = 5_000
export const MAX_FAVORITES = 1_000
export const MAX_FOLDER_NAME = 60

const MAX_TITLE = 200
const MAX_POSTER = 400
const MAX_ID = 200
const MEDIA_KINDS: readonly string[] = ['live', 'movie', 'series', 'episode'] satisfies MediaKind[]

export type Fields = Record<string, unknown>

export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseJson(text: string | null): unknown {
  if (text === null) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Text or number as text: providers mix both for ids. */
export function asText(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim() : ''
}

export function asCount(value: unknown): number {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof number === 'number' && Number.isFinite(number) && number > 0 ? number : 0
}

export function asInteger(value: unknown): number | undefined {
  const number = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof number === 'number' && Number.isInteger(number) && number >= 0 ? number : undefined
}

export function emptyData(): AccountData {
  return {
    schema: 2,
    favorites: [],
    folders: [],
    history: [],
    watched: {},
    hiddenCategories: { live: [], movie: [], series: [] },
  }
}

export function isEmptyData(data: AccountData): boolean {
  return data.favorites.length === 0 && data.folders.length === 0 && data.history.length === 0
    && Object.keys(data.watched).length === 0
    && Object.values(data.hiddenCategories).every((ids) => ids.length === 0)
}

export function cleanFolderName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, MAX_FOLDER_NAME).trimEnd()
}

function holdsSecret(url: string, secrets: readonly string[]): boolean {
  if (secrets.length === 0) return false
  const words = url.split(/[/?&=#:@]+/)
  return secrets.some((secret) => {
    if (!secret) return false
    const encoded = encodeURIComponent(secret)
    // A very short password is found by chance inside many addresses: it must be a whole word.
    if (secret.length < 4) return words.includes(secret) || words.includes(encoded)
    return url.includes(secret) || url.includes(encoded)
  })
}

export function cleanPoster(value: unknown, secrets: readonly string[]): string | undefined {
  const url = asText(value)
  if (!/^https?:\/\/[^/@]+(\/|$)/i.test(url) || url.length > MAX_POSTER || holdsSecret(url, secrets)) return undefined
  return url
}

/** Rebuilds a reference from its known fields only, so no stream URL can be stored by accident. */
export function cleanMedia(value: unknown, secrets: readonly string[]): SavedMedia | null {
  if (!isFields(value)) return null
  const kind = value.kind
  const id = asText(value.id)
  if (typeof kind !== 'string' || !MEDIA_KINDS.includes(kind) || !id || id.length > MAX_ID) return null
  if (typeof value.title !== 'string') return null
  const seriesId = asText(value.seriesId)
  if (kind === 'episode' && (!seriesId || seriesId.length > MAX_ID)) return null

  const poster = cleanPoster(value.poster, secrets)
  const ext = asText(value.ext).toLowerCase()
  const seriesTitle = asText(value.seriesTitle).slice(0, MAX_TITLE)
  const season = asInteger(value.season)
  const episode = asInteger(value.episode)
  return {
    key: mediaKey(kind as MediaKind, id, seriesId),
    kind: kind as MediaKind,
    id,
    title: value.title.slice(0, MAX_TITLE),
    ...(poster ? { poster } : {}),
    ...(/^[a-z0-9]{1,6}$/.test(ext) ? { ext } : {}),
    ...(kind === 'episode' ? { seriesId } : {}),
    ...(kind === 'episode' && seriesTitle ? { seriesTitle } : {}),
    ...(kind === 'episode' && season !== undefined ? { season } : {}),
    ...(kind === 'episode' && episode !== undefined ? { episode } : {}),
  }
}

export function historyKey(media: SavedMedia): MediaKey {
  return media.kind === 'episode' && media.seriesId ? mediaKey('series', media.seriesId) : media.key
}

/** `now` brings back the dates of a clock that ran ahead, or of a file written by hand. */
function asDate(value: unknown, now: number): number {
  return Math.min(asCount(value), now)
}

function cleanProgress(value: Fields, now: number): WatchMark {
  return {
    position: asCount(value.position),
    duration: asCount(value.duration),
    finished: value.finished === true,
    updatedAt: asDate(value.updatedAt, now),
  }
}

function uniqueBy<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = keyOf(item)
    return !seen.has(key) && seen.add(key)
  })
}

function cleanMediaList(value: unknown, secrets: readonly string[]): SavedMedia[] {
  const items = asList(value).map((item) => cleanMedia(item, secrets)).filter((item) => item !== null)
  return uniqueBy(items, (item) => item.key)
}

function cleanFolder(value: unknown, secrets: readonly string[], now: number): CustomFolder | null {
  if (!isFields(value) || typeof value.name !== 'string') return null
  const name = cleanFolderName(value.name)
  if (!name) return null
  const createdAt = asDate(value.createdAt, now)
  return {
    id: asText(value.id) || `f${hashText(name)}`,
    name,
    items: cleanMediaList(value.items, secrets),
    createdAt,
    updatedAt: asDate(value.updatedAt, now) || createdAt,
  }
}

function cleanHistoryEntry(value: unknown, secrets: readonly string[], now: number): HistoryEntry | null {
  if (!isFields(value)) return null
  const media = cleanMedia(value.media, secrets)
  return media && { key: historyKey(media), media, ...cleanProgress(value, now) }
}

function cleanWatched(value: unknown, now: number): Record<MediaKey, WatchMark> {
  if (!isFields(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, mark]) =>
      /^(movie|episode):/.test(key) && isFields(mark) ? [[key, cleanProgress(mark, now)]] : [],
    ),
  )
}

function newestFirst(a: { updatedAt: number }, b: { updatedAt: number }): number {
  return b.updatedAt - a.updatedAt
}

/** Checks everything entry by entry: a damaged entry is left out, its neighbours are kept. */
export function cleanData(value: unknown, secrets: readonly string[] = [], now = Infinity): AccountData {
  const fields = isFields(value) ? value : {}
  const hidden = isFields(fields.hiddenCategories) ? fields.hiddenCategories : {}
  const hiddenIds = (kind: SectionKind) => [...new Set(asList(hidden[kind]).map(asText).filter(Boolean))]
  const history = asList(fields.history).map((entry) => cleanHistoryEntry(entry, secrets, now)).filter((entry) => entry !== null)
  return {
    schema: 2,
    favorites: cleanMediaList(fields.favorites, secrets),
    folders: mergeFolders(
      [],
      asList(fields.folders).map((folder) => cleanFolder(folder, secrets, now)).filter((folder) => folder !== null),
    ),
    history: uniqueBy(history.sort(newestFirst), (entry) => entry.key),
    watched: cleanWatched(fields.watched, now),
    hiddenCategories: { live: hiddenIds('live'), movie: hiddenIds('movie'), series: hiddenIds('series') },
  }
}

function limitHistory(history: HistoryEntry[]): HistoryEntry[] {
  const room = { ...MAX_HISTORY }
  return history.filter(({ media }) => room[media.kind === 'episode' ? 'series' : media.kind]-- > 0)
}

/** The mark of an episode or a film still in the history stays, whatever its age: it holds the position to resume. */
function limitWatched(watched: AccountData['watched'], history: HistoryEntry[]): AccountData['watched'] {
  const marks = Object.entries(watched)
  if (marks.length <= MAX_WATCHED) return watched
  const inHistory = new Set(history.map(({ media }) => media.key))
  return Object.fromEntries(marks.sort(([, a], [, b]) => newestFirst(a, b)).filter(([key], index) => index < MAX_WATCHED || inHistory.has(key)))
}

/** The oldest history entries and marks leave first. The newest favorites are at the start of the list. */
export function limitData(data: AccountData, maxFavorites: number): AccountData {
  const history = limitHistory(data.history)
  return {
    ...data,
    favorites: data.favorites.slice(0, maxFavorites),
    history,
    watched: limitWatched(data.watched, history),
  }
}

function mergeFolders(base: CustomFolder[], added: CustomFolder[]): CustomFolder[] {
  const folders = base.map((folder) => ({ ...folder }))
  for (const folder of added) {
    const name = folder.name.toLocaleLowerCase()
    const twin = folders.find((entry) => entry.id === folder.id)
      ?? folders.find((entry) => entry.name.toLocaleLowerCase() === name)
    if (!twin) {
      folders.push({ ...folder })
      continue
    }
    twin.items = uniqueBy([...twin.items, ...folder.items], (item) => item.key)
    twin.updatedAt = Math.max(twin.updatedAt, folder.updatedAt)
  }
  return folders
}

/** Providers often host their own pictures: an address is enough to name them. The catalog gives the pictures back. */
export function withoutPosters(data: AccountData): AccountData {
  const strip = ({ poster: _poster, ...media }: SavedMedia): SavedMedia => media
  return {
    ...data,
    favorites: data.favorites.map(strip),
    folders: data.folders.map((folder) => ({ ...folder, items: folder.items.map(strip) })),
    history: data.history.map((entry) => ({ ...entry, media: strip(entry.media) })),
  }
}

/** Loses nothing from either side, and gives the same result when it runs twice. On a tie, `base` wins. */
export function mergeData(base: AccountData, added: AccountData): AccountData {
  const watched = { ...base.watched }
  for (const [key, mark] of Object.entries(added.watched)) {
    if (!watched[key] || mark.updatedAt > watched[key].updatedAt) watched[key] = mark
  }
  const hidden = (kind: SectionKind) => [...new Set([...base.hiddenCategories[kind], ...added.hiddenCategories[kind]])]
  return {
    schema: 2,
    favorites: uniqueBy([...base.favorites, ...added.favorites], (item) => item.key),
    folders: mergeFolders(base.folders, added.folders),
    history: uniqueBy([...base.history, ...added.history].sort(newestFirst), (entry) => entry.key),
    watched,
    hiddenCategories: { live: hidden('live'), movie: hidden('movie'), series: hidden('series') },
  }
}
