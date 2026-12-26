import { AppError, type CatalogEpisode, type CatalogItem, type CatalogSection, type SectionKind } from '@/contracts'
import { m3uItemId, m3uSeriesId } from './ids'
import { containsSecret } from './images'
import { cleanEpisodeTitle, findEpisodeMarker } from './media'
import { addCategory, buildSection } from './section'
import { cleanLine, webUrl, yearInTitle } from './text'

export interface M3uOptions {
  /** Unix milliseconds. Now by default. */
  fetchedAt?: number
  /** Texts that must not appear in a kept image address, see `accountSecrets`. */
  secrets?: readonly string[]
}

const DEFAULT_GROUP = 'Général'
const UNTITLED = 'Sans titre'
const MAX_URL_LENGTH = 4_096

const STREAM_URL = /^(?:https?|rtmp|rtsp|udp|rtp|mms):\/\/[^\s/]/i
const VIDEO_FILE = /^(?:mp4|mkv|avi|mov|webm|m4v|flv|wmv|mpg|mpeg)$/
const SERIES_GROUP = /(?<!\p{L})(?:s[ée]ries?|saisons?|seasons?|tv shows?)(?!\p{L})/iu
// "Cinéma" and "UHD" are left out: they name channel groups as often as film groups.
const MOVIE_GROUP = /(?<!\p{L})(?:vod|films?|movies?|box office)(?!\p{L})/iu

interface Entry {
  title: string
  logo: string
  group: string
  epgId: string
  channelNumber: string
}

/** An address already met, with the title it had in the file. */
interface Known {
  url: string
  title: string
  id: string
  /** Missing for an episode, whose folders are those of its series. */
  item?: CatalogItem
}

/** Reads a playlist. Throws `empty_playlist` when it contains no entry, which includes a web page or any other text. */
export function parseM3u(text: string, { fetchedAt = Date.now(), secrets = [] }: M3uOptions = {}): Record<SectionKind, CatalogSection> {
  const items: Record<SectionKind, CatalogItem[]> = { live: [], movie: [], series: [] }
  const groups: Record<SectionKind, Map<string, string>> = { live: new Map(), movie: new Map(), series: new Map() }
  const groupIds = new Map<string, { id: string; name: string }>()
  const episodes: Record<string, CatalogEpisode[]> = {}
  const seriesById = new Map<string, CatalogItem>()
  const known: Record<SectionKind, KnownEntries> = { live: new KnownEntries(), movie: new KnownEntries(), series: new KnownEntries() }
  let isEmpty = true

  let entry: Entry | null = null
  let extGroup = ''

  for (let start = 0; start < text.length;) {
    let end = text.indexOf('\n', start)
    if (end < 0) end = text.length
    const line = text.slice(start, end).trim()
    start = end + 1
    if (!line) continue

    if (line.charCodeAt(0) === 35 /* # */) {
      if (/^#EXTINF:/i.test(line)) entry = readEntry(line)
      else if (/^#EXTGRP:/i.test(line)) extGroup = line.slice(8).trim()
      continue
    }
    if (line.length > MAX_URL_LENGTH || !STREAM_URL.test(line)) {
      // This address is not playable: its title must not go to the next one.
      entry = null
      extGroup = ''
      continue
    }

    const path = pathOf(line)
    const title = cleanLine(entry?.title ?? '') || titleFromPath(path)
    const group = groupOf(entry?.group || extGroup || DEFAULT_GROUP)
    const { kind, marker } = classify(path, title, group.name)
    const ext = extensionOf(path)
    const poster = readPoster(entry?.logo, secrets)

    isEmpty = false
    if (!groups[kind].has(group.id)) groups[kind].set(group.id, group.name)
    const { entry: content, isNew } = known[kind].register(line, title)
    const { id } = content

    if (kind === 'series') {
      const seriesTitle = marker ? marker.before || marker.after || group.name : title
      const seriesId = m3uSeriesId(seriesTitle)
      let series = seriesById.get(seriesId)
      if (!series) {
        const year = yearInTitle(seriesTitle)
        series = { id: seriesId, kind, title: seriesTitle, categoryId: group.id, ...(year ? { year } : {}) }
        seriesById.set(seriesId, series)
        items.series.push(series)
        episodes[seriesId] = []
      }
      addCategory(series, group.id)
      if (poster && !series.poster) series.poster = poster
      const list = episodes[seriesId]
      const number = marker ? marker.number : list.length + 1
      if (isNew) list.push({
        id,
        season: marker ? marker.season : 1,
        number,
        // Without a marker, the entry is the whole content: its title says more than "Épisode 1".
        title: marker ? cleanEpisodeTitle(marker.before ? marker.after : '', number) : title,
        ...(ext ? { ext } : {}),
        url: line,
      })
    } else if (content.item) {
      addCategory(content.item, group.id)
    } else {
      const channelNumber = kind === 'live' && entry && /^\d{1,6}$/.test(entry.channelNumber) ? Number(entry.channelNumber) : undefined
      const epgId = kind === 'live' && entry ? cleanLine(entry.epgId) : ''
      const year = kind === 'movie' ? yearInTitle(title) : undefined
      content.item = {
        id,
        kind,
        title,
        categoryId: group.id,
        ...(poster ? { poster } : {}),
        ...(year ? { year } : {}),
        ...(ext ? { ext } : {}),
        ...(channelNumber !== undefined ? { number: channelNumber } : {}),
        ...(epgId ? { epgId } : {}),
        url: line,
      }
      items[kind].push(content.item)
    }
    entry = null
    extGroup = ''
  }

  if (isEmpty) throw new AppError('empty_playlist')
  for (const list of Object.values(episodes)) list.sort((a, b) => a.season - b.season || a.number - b.number)

  /** Two spellings of a name ("Sport", " SPORT ") are one group, two alphabets are two. */
  function groupOf(raw: string): { id: string; name: string } {
    let group = groupIds.get(raw)
    if (!group) {
      const name = cleanLine(raw) || DEFAULT_GROUP
      group = { id: name.normalize('NFKC').toLowerCase(), name }
      groupIds.set(raw, group)
    }
    return group
  }

  const section = (kind: SectionKind) => buildSection({
    kind,
    items: items[kind],
    categories: Array.from(groups[kind], ([id, name]) => ({ id, name })),
    fetchedAt,
    ...(kind === 'series' ? { m3uEpisodes: episodes } : {}),
  })
  return { live: section('live'), movie: section('movie'), series: section('series') }
}

/**
 * Gives each content its id. The same address and title met again, usually in another group, are the same
 * content; other entries that share an id get "~2", "~3"… in file order.
 */
class KnownEntries {
  private readonly first = new Map<string, Known>()
  private readonly others = new Map<string, Known>()
  private readonly counts = new Map<string, number>()

  register(url: string, title: string): { entry: Known; isNew: boolean } {
    const baseId = m3uItemId(url, title)
    const first = this.first.get(baseId)
    if (!first) return this.add(this.first, baseId, { url, title, id: baseId })
    if (first.url === url && first.title === title) return { entry: first, isNew: false }

    const key = `${baseId}\n${url}\n${title}`
    const other = this.others.get(key)
    if (other) return { entry: other, isNew: false }
    const count = (this.counts.get(baseId) ?? 1) + 1
    this.counts.set(baseId, count)
    return this.add(this.others, key, { url, title, id: `${baseId}~${count}` })
  }

  private add(entries: Map<string, Known>, key: string, entry: Known) {
    entries.set(key, entry)
    return { entry, isNew: true }
  }
}

/** The title starts at the first comma that is not inside an attribute value. */
function readEntry(line: string): Entry {
  const entry: Entry = { title: '', logo: '', group: '', epgId: '', channelNumber: '' }
  let name = ''
  let position = 8 // after "#EXTINF:"
  let comma = line.indexOf(',', position)
  for (;;) {
    if (comma >= 0 && comma < position) comma = line.indexOf(',', position)
    const quote = line.indexOf('"', position)
    if (comma >= 0 && (quote < 0 || comma < quote)) {
      entry.title = line.slice(comma + 1)
      break
    }
    if (quote < 0) break
    if (line[quote - 1] !== '=') {
      position = quote + 1
      continue
    }
    const close = closingQuote(line, quote + 1)
    if (close < 0) {
      // The value never ends: the title is after the last comma, if there is one.
      const last = line.lastIndexOf(',')
      if (last > quote) entry.title = line.slice(last + 1)
      break
    }
    const value = line.slice(quote + 1, close)
    switch (/[\w-]+$/.exec(line.slice(Math.max(position, quote - 20), quote - 1))?.[0].toLowerCase()) {
      case 'tvg-logo': entry.logo = value; break
      case 'group-title': entry.group = value; break
      case 'tvg-id': entry.epgId = value; break
      case 'tvg-chno': entry.channelNumber = value.trim(); break
      case 'tvg-name': name = value; break
    }
    position = close + 1
  }
  entry.title = entry.title.trim() || name
  return entry
}

/** Values may contain quotes themselves: the closing one comes before a space, a comma or the end. */
function closingQuote(line: string, from: number): number {
  for (let quote = line.indexOf('"', from); quote >= 0; quote = line.indexOf('"', quote + 1)) {
    const next = line.charCodeAt(quote + 1)
    if (Number.isNaN(next) || next === 32 || next === 9 || next === 44) return quote
  }
  return -1
}

function classify(path: string, title: string, group: string) {
  const live = { kind: 'live', marker: null } as const
  const movie = { kind: 'movie', marker: null } as const

  // The address of an Xtream server says what it is; /<user>/<password>/<id> is a channel.
  const folder = /\/(live|movie|series)\//i.exec(path)?.[1].toLowerCase()
  if (folder === 'live' || /^\/+[^/]+\/+[^/]+\/+\d+$/.test(path)) return live
  if (folder === 'movie') return movie
  if (folder === 'series') return { kind: 'series', marker: findEpisodeMarker(title) } as const

  const ext = extensionOf(path)
  if (ext === 'ts') return live
  // A video file is a film or an episode, and .m3u8 serves both channels and videos: the title decides.
  const marker = findEpisodeMarker(title)
  if (marker) return { kind: 'series', marker } as const
  if (ext === 'm3u8') return live
  if (SERIES_GROUP.test(group)) return { kind: 'series', marker: null } as const
  return (ext && VIDEO_FILE.test(ext)) || MOVIE_GROUP.test(group) ? movie : live
}

/** Path without host, query string or fragment. */
function pathOf(url: string): string {
  const slash = url.indexOf('/', url.indexOf('://') + 3)
  if (slash < 0) return ''
  const end = url.slice(slash).search(/[?#]/)
  return end < 0 ? url.slice(slash) : url.slice(slash, slash + end)
}

function extensionOf(path: string): string | undefined {
  return /\.([a-z0-9]{1,6})$/i.exec(path)?.[1].toLowerCase()
}

/** Only the file name: the rest of the path may hold a password. */
function titleFromPath(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1).replace(/\.[a-z0-9]{1,6}$/i, '')
  try {
    return cleanLine(decodeURIComponent(file)) || UNTITLED
  } catch {
    return cleanLine(file) || UNTITLED
  }
}

function readPoster(logo: string | undefined, secrets: readonly string[]): string | undefined {
  const poster = logo ? webUrl(logo) : undefined
  return poster && !containsSecret(poster, secrets) ? poster : undefined
}
