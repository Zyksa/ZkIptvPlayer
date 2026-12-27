import type { AccountData, AccountDraft, CustomFolder, HistoryEntry, SavedMedia, WatchMark } from '@/contracts'
import { hashText, m3uItemId, m3uSeriesId, mediaKey } from '@/domain/ids'
import { decodeEntities } from '@/domain/text'
import {
  asCount, asInteger, asText, cleanData, cleanFolderName, emptyData, historyKey, isEmptyData, isFields, parseJson,
  type Fields,
} from './account-data'
import { createAccount, normalizePlaylistUrl, readStreamAddress, secretsOf, type Provider } from './accounts'
import { playlistEpisode, playlistMedia, repairPlaylistTitle } from './v1-playlist'

export const V1_SESSION = 'zkplayer_auth_session'
export const V1_FAVORITES = 'zkplayer_favorites'
export const V1_HISTORY = 'zkplayer_continue_watching'
export const V1_FOLDERS = 'zkplayer_custom_folders_v1'
export const V1_PROGRESS = 'zkplayer_series_progress_v1'
export const V1_SETTINGS = 'zkplayer_settings'
export const V1_CATALOG = 'zkplayer_m3u_cache'

/**
 * Removal order after a migration. Each key goes before the ones that help to
 * attribute it, so an interrupted removal cannot send the rest to the wrong account.
 */
export const V1_KEYS = [V1_PROGRESS, V1_FAVORITES, V1_FOLDERS, V1_HISTORY, V1_SETTINGS, V1_CATALOG, V1_SESSION]

const FINISHED_RATIO = 0.95
const UNTITLED = 'Sans titre'

type AccountKind = 'xtream' | 'm3u'
const ACCOUNT_KINDS: readonly AccountKind[] = ['xtream', 'm3u']

/**
 * Data waiting for its account. An empty host means that nothing in the data names its provider.
 * The same content has another id in an Xtream account and in a playlist, and only the
 * address tells both: they are written while the address is still known.
 */
export interface LegacyGroup extends Provider {
  /** Kind of account that created the data. */
  native: AccountKind
  xtream: AccountData
  m3u: AccountData
}

export interface V1Data {
  session: AccountDraft | null
  groups: LegacyGroup[]
  /** null when version 1 saved no settings. */
  preferences: Fields | null
}

interface V1Media extends Provider {
  native: AccountKind
  xtream?: SavedMedia
  m3u?: SavedMedia
}

type ReadKey = (key: string) => string | null

/** Reads a list, or the whole objects at the start of a list that was cut short. */
export function readList(text: string | null): Fields[] {
  if (!text) return []
  const parsed = parseJson(text)
  if (parsed !== undefined) return Array.isArray(parsed) ? parsed.filter(isFields) : []

  const items: Fields[] = []
  let depth = 0
  let start = -1
  let quoted = false
  for (let i = text.indexOf('[') + 1; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '\\') i++
      else if (char === '"') quoted = false
    } else if (char === '"') {
      quoted = true
    } else if (char === '{' || char === '[') {
      if (depth++ === 0) start = i
    } else if (char === '}' || char === ']') {
      if (--depth < 0) break
      const item = depth === 0 ? parseJson(text.slice(start, i + 1)) : undefined
      if (isFields(item)) items.push(item)
    }
  }
  return items
}

function readMap(text: string | null): Fields {
  const parsed = parseJson(text)
  return isFields(parsed) ? parsed : {}
}

export function readV1Session(text: string | null): AccountDraft | null {
  const session = readMap(text)
  // Version 1 ignored a session without this flag.
  if (session.rememberMe !== true) return null
  const { xtreamCreds, m3uCreds } = session
  if (session.mode === 'xtream' && isFields(xtreamCreds)) {
    const { serverUrl, username, password } = xtreamCreds
    if (typeof password !== 'string' || !asText(serverUrl) || !asText(username)) return null
    return { kind: 'xtream', server: asText(serverUrl), username: asText(username), password }
  }
  if (session.mode === 'm3u' && isFields(m3uCreds) && asText(m3uCreds.playlistUrl)) {
    const name = asText(m3uCreds.name)
    return {
      kind: 'm3u',
      url: asText(m3uCreds.playlistUrl),
      // Name given by version 1 when the user typed none.
      ...(name && name !== 'Ma Playlist M3U' ? { label: name } : {}),
    }
  }
  return null
}

function isUsable(draft: AccountDraft): boolean {
  try {
    createAccount(draft, { id: '-', createdAt: 0, remember: true })
    return true
  } catch {
    return false
  }
}

function isWebUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  try {
    return Boolean(new URL(url).host)
  } catch {
    return false
  }
}

/** "Les Marées - S2E5: Le phare" was built by version 1 from the series and the episode. */
function seriesTitleOf(title: string): string {
  return /^(.+?) - S\d+E[^:]*: /s.exec(title)?.[1].trim() ?? ''
}

function readMedia(raw: Fields, sessionKind: AccountKind | null): V1Media | null {
  const legacyId = /^(live|movie|series)_(?!undefined|null|NaN)(.+)$/.exec(asText(raw.id))
  const url = asText(raw.streamUrl)
  const usableUrl = isWebUrl(url)
  const stream = usableUrl ? readStreamAddress(url) : null
  const type = legacyId?.[1] ?? asText(raw.type)
  const [, seriesId, episodeId] = (type === 'series' && /^(.+?)_e(.+)$/.exec(legacyId?.[2] ?? '')) || []
  const number = legacyId?.[2] ?? ''
  if (type !== 'live' && type !== 'movie' && type !== 'series') return null
  if (!number && !usableUrl) return null

  // In a playlist, version 1 numbered the entries by their position: the number only
  // matches the address for an Xtream account. A series card never had an address there.
  const native: AccountKind = episodeId || (stream && stream.kind === type && stream.id === number)
    ? 'xtream'
    : usableUrl ? 'm3u' : url ? sessionKind ?? 'xtream' : 'xtream'

  const rawTitle = asText(raw.title) || asText(raw.episodeTitle) || UNTITLED
  // Decoded like the titles of the current catalog, which the ids of a playlist depend on.
  const title = decodeEntities(native === 'm3u' ? repairPlaylistTitle(rawTitle) : rawTitle)
  const common = { poster: asText(raw.poster) || asText(raw.icon) || undefined }
  const ext = asText(raw.containerExtension) || stream?.ext
  const media: V1Media = { native, host: stream?.host ?? '', username: stream?.username ?? '' }

  if (episodeId) {
    const seriesTitle = seriesTitleOf(title)
    const episode = {
      id: episodeId,
      title: decodeEntities(asText(raw.episodeTitle)) || title,
      seriesTitle,
      season: asInteger(raw.seasonNum),
      episode: asInteger(raw.episodeNum),
      ext,
      ...common,
    }
    media.xtream = { ...episode, key: mediaKey('episode', episodeId, seriesId), kind: 'episode', seriesId }
    if (seriesTitle) {
      const id = stream ? m3uItemId(url, title) : `xseries${episodeId}`
      media.m3u = { ...common, ...playlistEpisode({ ...episode, id }) }
    }
    return media
  }

  if (native === 'xtream') {
    media.xtream = { key: mediaKey(type, number), kind: type, id: number, title, ext, ...common }
  } else if (stream && stream.kind !== 'series') {
    media.xtream = { key: mediaKey(stream.kind, stream.id), kind: stream.kind, id: stream.id, title, ext, ...common }
  }
  if (usableUrl) {
    media.m3u = { ...common, ...playlistMedia(url, title, asText(raw.categoryId)) }
  } else {
    // Same form as `m3uItemId`. A position in an old playlist would name another entry, so it is not used.
    const id = type === 'series' ? m3uSeriesId(title)
      : native === 'xtream' ? `x${type}${number}` : `h${hashText(`${url}|${title}`)}`
    media.m3u = { key: mediaKey(type, id), kind: type, id, title, ext, ...common }
  }
  return media
}

function readPreferences(text: string | null): Fields | null {
  const settings = parseJson(text)
  if (!isFields(settings)) return null
  const megabytes = asCount(settings.bufferSizeMb)
  return {
    autoPlayNext: settings.autoPlayNextEpisode,
    hardwareDecoding: settings.hardwareAcceleration,
    seekStep: settings.seekStepSeconds,
    ...(megabytes ? { bufferLevel: bufferLevel(megabytes) } : {}),
  }
}

function bufferLevel(megabytes: number): string {
  if (megabytes <= 16) return 'short'
  if (megabytes <= 64) return 'normal'
  return megabytes <= 128 ? 'long' : 'very_long'
}

/** Turns everything version 1 saved into the current format, sorted by provider. Writes nothing. */
export function readV1(read: ReadKey): V1Data {
  const draft = readV1Session(read(V1_SESSION))
  const session = draft && isUsable(draft) ? draft : null
  const sessionKind = session?.kind ?? null
  const favorites = readList(read(V1_FAVORITES))
  const folders = readList(read(V1_FOLDERS))
  const history = readList(read(V1_HISTORY))
    .sort((a, b) => asCount(b.lastWatched) - asCount(a.lastWatched))
  const progress = Object.entries(readMap(read(V1_PROGRESS)))

  const historyMedia = history.map((entry): Fields => {
    const media = isFields(entry.media) ? entry.media : {}
    return { ...media, id: asText(media.id) || entry.id }
  })
  const everything = [...historyMedia, ...favorites, ...folders.flatMap((folder) => listOf(folder.items))]

  // Version 1 nested every following episode inside an entry.
  const rawById = new Map<string, Fields>()
  for (const first of everything) {
    for (let raw: unknown = first; isFields(raw); raw = raw.nextEpisode) {
      const id = asText(raw.id)
      if (id && !rawById.has(id)) rawById.set(id, raw)
    }
  }

  const secrets = new Set<string>(session ? sessionSecrets(session) : [])
  for (const raw of everything) {
    const password = readStreamAddress(asText(raw.streamUrl))?.password
    if (password) secrets.add(password)
  }

  // A series card carries no address: an episode of the same series tells its provider.
  const episodesBySeries = new Map<string, SeriesOwner[]>()
  for (const raw of everything) {
    const media = readMedia(raw, sessionKind)
    const seriesId = media?.xtream?.seriesId
    if (!media || !seriesId || !media.host) continue
    const owners = episodesBySeries.get(seriesId) ?? []
    owners.push({ host: media.host, username: media.username, title: media.xtream?.seriesTitle ?? '' })
    episodesBySeries.set(seriesId, owners)
  }
  function ownerOfSeries(seriesId: string, title?: string): SeriesOwner | null {
    const owners = (episodesBySeries.get(seriesId) ?? []).filter((owner) => title === undefined || owner.title === title)
    const [first] = owners
    return first && owners.every((owner) => owner.host === first.host && owner.username === first.username) ? first : null
  }

  const readOwned = (raw: Fields): V1Media | null => {
    const media = readMedia(raw, sessionKind)
    if (media?.xtream?.kind === 'series' && !media.host) {
      const owner = ownerOfSeries(media.xtream.id, media.xtream.title)
      if (owner) return { ...media, host: owner.host, username: owner.username }
    }
    return media
  }

  const groups = new Map<string, LegacyGroup>()
  function groupOf({ native, host, username }: V1Media): LegacyGroup {
    const key = `${native}|${host}|${username}`
    let group = groups.get(key)
    if (!group) {
      group = { native, host, username, xtream: emptyData(), m3u: emptyData() }
      groups.set(key, group)
    }
    return group
  }
  function place(media: V1Media | null, add: (data: AccountData, saved: SavedMedia, kind: AccountKind) => void) {
    if (!media) return
    const group = groupOf(media)
    for (const kind of ACCOUNT_KINDS) {
      const saved = media[kind]
      if (saved) add(group[kind], saved, kind)
    }
  }

  for (const raw of favorites) place(readOwned(raw), (data, saved) => data.favorites.push(saved))
  for (const raw of folders) placeFolder(raw)
  const following = new Map<HistoryEntry, SavedMedia>()
  history.forEach((entry, index) => placeHistory(entry, historyMedia[index]))
  for (const [seriesId, last] of progress) placeProgress(seriesId, last)
  skipFinishedEpisodes()

  function placeFolder(raw: Fields) {
    const name = cleanFolderName(asText(raw.name))
    if (!name) return
    const createdAt = asCount(raw.createdAt)
    const shell = {
      id: asText(raw.id) || `f${hashText(name)}`, name, createdAt, updatedAt: asCount(raw.updatedAt) || createdAt,
    }
    const folderIn = (data: AccountData): CustomFolder => {
      let folder = data.folders.find((entry) => entry.id === shell.id)
      if (!folder) data.folders.push(folder = { ...shell, items: [] })
      return folder
    }
    const items = listOf(raw.items).map(readOwned).filter((media) => media !== null)
    for (const media of items) place(media, (data, saved) => folderIn(data).items.push(saved))
    if (items.length > 0) return
    for (const native of ACCOUNT_KINDS) folderIn(groupOf({ native, host: '', username: '' })[native])
  }

  function placeHistory(entry: Fields, raw: Fields) {
    const next = isFields(raw.nextEpisode) ? readMedia(raw.nextEpisode, sessionKind) : null
    place(readMedia(raw, sessionKind), (data, saved, kind) => {
      const live = saved.kind === 'live'
      const position = live ? 0 : asCount(entry.currentTime)
      const duration = live ? 0 : asCount(entry.duration)
      const mark: WatchMark = {
        position,
        duration,
        finished: duration > 0 && position / duration >= FINISHED_RATIO,
        updatedAt: asCount(entry.lastWatched),
      }
      if (!live) data.watched[saved.key] ??= mark
      const key = historyKey(saved)
      // Newest first: a later one is an older episode of the same series.
      if (data.history.some((known) => known.key === key)) return
      const added = { key, media: saved, ...mark }
      data.history.push(added)
      const nextSaved = next?.[kind]
      if (nextSaved) following.set(added, nextSaved)
    })
  }

  /** Last episode started in each series, saved without a date. It is at least as recent as the history. */
  function placeProgress(seriesId: string, last: unknown) {
    if (!isFields(last)) return
    const episodeId = /^series_.+?_e(.+)$/.exec(asText(last.mediaId))?.[1]
    if (!episodeId) return
    const season = asInteger(last.seasonNum)
    const known = rawById.get(asText(last.mediaId))
    const owner = ownerOfSeries(seriesId)
    const media: V1Media | null = known ? readMedia(known, sessionKind) : {
      native: 'xtream',
      host: owner?.host ?? '',
      username: owner?.username ?? '',
      xtream: {
        key: mediaKey('episode', episodeId, seriesId),
        kind: 'episode',
        id: episodeId,
        title: season === undefined ? UNTITLED : `Saison ${season}`,
        seriesId,
        seriesTitle: owner?.title,
        season,
      },
    }
    place(media, (data, saved) => {
      const key = historyKey(saved)
      const index = data.history.findIndex((entry) => entry.key === key)
      const current = data.history[index]
      if (current?.media.key === saved.key) return
      const mark = data.watched[saved.key]
      const entry: HistoryEntry = {
        key,
        media: saved,
        position: mark && !mark.finished ? mark.position : 0,
        duration: mark?.duration ?? 0,
        finished: false,
        updatedAt: current?.updatedAt ?? 0,
      }
      if (current) data.history[index] = entry
      else data.history.push(entry)
    })
  }

  /** A finished episode would hide its series from "resume": move on to the next one, as playback does. */
  function skipFinishedEpisodes() {
    for (const group of groups.values()) {
      for (const kind of ACCOUNT_KINDS) {
        const data = group[kind]
        data.history = data.history.map((entry) => {
          const next = entry.finished ? following.get(entry) : undefined
          if (!next) return entry
          const mark = data.watched[next.key]
          return {
            ...entry,
            media: next,
            position: mark && !mark.finished ? mark.position : 0,
            duration: mark?.duration ?? 0,
            finished: false,
          }
        })
      }
    }
  }

  const secretList = [...secrets]
  return {
    session,
    groups: [...groups.values()]
      .map((group) => ({ ...group, xtream: cleanData(group.xtream, secretList), m3u: cleanData(group.m3u, secretList) }))
      .filter((group) => !isEmptyData(group.xtream) || !isEmptyData(group.m3u)),
    preferences: readPreferences(read(V1_SETTINGS)),
  }
}

interface SeriesOwner extends Provider {
  title: string
}

function listOf(value: unknown): Fields[] {
  return Array.isArray(value) ? value.filter(isFields) : []
}

function sessionSecrets(session: AccountDraft): string[] {
  if (session.kind === 'xtream') return [session.password]
  return secretsOf({ id: '', label: '', remember: true, createdAt: 0, kind: 'm3u', ...normalizePlaylistUrl(session.url) })
}

/**
 * Smaller version 1 value with everything the migration needs. A chain of episodes can
 * fill the whole storage by itself, which leaves no room to write the new format.
 */
export function compactV1(key: string, text: string, options: { hidePasswords: boolean }): string {
  const compactMedia = (raw: unknown, depth = 1): unknown => {
    if (!isFields(raw)) return raw
    const { nextEpisode, ...media } = raw
    if (options.hidePasswords) media.streamUrl = hidePassword(asText(media.streamUrl))
    return isFields(nextEpisode) && depth > 0 ? { ...media, nextEpisode: compactMedia(nextEpisode, depth - 1) } : media
  }
  const items = readList(text).map((item) => {
    if (key === V1_HISTORY) return { ...item, media: compactMedia(item.media) }
    if (key === V1_FOLDERS) return { ...item, items: listOf(item.items).map((media) => compactMedia(media)) }
    return compactMedia(item)
  })
  return JSON.stringify(items)
}

/** The password segment is replaced, and the query dropped: no id depends on them. */
function hidePassword(input: string): string {
  if (!isWebUrl(input)) return ''
  const url = new URL(input)
  if (readStreamAddress(input)) {
    const segments = url.pathname.split('/')
    segments[segments.length - 2] = '-'
    url.pathname = segments.join('/')
  }
  return `${url.origin}${url.pathname}`
}
