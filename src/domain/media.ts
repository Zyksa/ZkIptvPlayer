import type { CatalogEpisode, CatalogItem, SavedMedia } from '@/contracts'
import { mediaKey } from './ids'

/** The only way to build what gets saved: known fields one by one, so a stream URL never slips in. */
export function toSavedMedia(item: CatalogItem): SavedMedia {
  return {
    key: mediaKey(item.kind, item.id),
    kind: item.kind,
    id: item.id,
    title: item.title,
    ...(item.poster ? { poster: item.poster } : {}),
    ...(item.ext ? { ext: item.ext } : {}),
  }
}

export function episodeToSavedMedia(
  series: Pick<CatalogItem, 'id' | 'title' | 'poster'>,
  episode: CatalogEpisode,
): SavedMedia {
  const poster = series.poster ?? episode.image
  return {
    key: mediaKey('episode', episode.id, series.id),
    kind: 'episode',
    id: episode.id,
    title: episode.title,
    ...(poster ? { poster } : {}),
    ...(episode.ext ? { ext: episode.ext } : {}),
    seriesId: series.id,
    seriesTitle: series.title,
    season: episode.season,
    episode: episode.number,
  }
}

/** "S1 É3" */
export function episodeLabel(season: number, episode: number): string {
  return `S${season} É${episode}`
}

export interface EpisodeMarker {
  season: number
  number: number
  /** What precedes the marker, usually the series title. */
  before: string
  /** What follows it, usually the episode title. */
  after: string
}

// Strict on purpose: "Galaxy S24", "16x9" and "Relais 4x100" are not episodes.
const EPISODE_MARKERS = [
  /(?<![\p{L}\p{N}])s(\d{1,3})[\s._-]*ep?(\d{1,4})(?:[\s-]*e\d{1,4})*(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(\d{1,2})x(\d{2})(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:saison|season)\s*(\d{1,3})[\s,._:|–-]*(?:[ée]pisode|ep\.?)\s*(\d{1,4})(?![\p{L}\p{N}])/iu,
]

/** Finds "S01E02", "1x02" or "Saison 1 Épisode 2" in a title. */
export function findEpisodeMarker(title: string): EpisodeMarker | null {
  // Every marker holds a digit, and most titles have none.
  if (!/\d/.test(title)) return null
  const text = title.normalize('NFC')
  for (const pattern of EPISODE_MARKERS) {
    const match = pattern.exec(text)
    if (!match) continue
    return {
      season: Number(match[1]),
      number: Number(match[2]),
      before: trimSeparators(text.slice(0, match.index)),
      after: trimSeparators(text.slice(match.index + match[0].length)),
    }
  }
  return null
}

const SEPARATORS = String.raw`[\s:|.,_–—-]`
const LEADING_SEPARATORS = new RegExp(`^${SEPARATORS}+`)
const TRAILING_SEPARATORS = /[\s:|,_–—([-]+$/

function trimSeparators(text: string): string {
  return text.replace(LEADING_SEPARATORS, '').replace(TRAILING_SEPARATORS, '')
}

/**
 * Title of an episode without what the page already shows: series title, "S01E02", "Épisode 2 :", file extension.
 * Falls back to "Épisode 2", so the result is never empty.
 */
export function cleanEpisodeTitle(title: string, number: number, seriesTitle = ''): string {
  let text = title.normalize('NFC').replace(/\.(?:mkv|mp4|avi|ts|m4v|mov)$/i, '')
  text = findEpisodeMarker(text)?.after ?? trimSeparators(text)

  const series = trimSeparators(seriesTitle.normalize('NFC'))
  if (series && text.toLowerCase().startsWith(series.toLowerCase())) {
    const rest = text.slice(series.length)
    // "Lost" is a prefix of "Lost - Le vol", not of "Lostalgie".
    if (!rest || /^\s*[:|–—-]/.test(rest)) text = trimSeparators(rest)
  }

  const generic = new RegExp(`^(?:[ée]pisode|ep\\.?|e)\\s*0*${number}(?:\\s*[:|.,–—-]\\s*|\\s*$)`, 'iu')
  while (generic.test(text)) text = text.replace(generic, '')
  return trimSeparators(text) || `Épisode ${number}`
}
