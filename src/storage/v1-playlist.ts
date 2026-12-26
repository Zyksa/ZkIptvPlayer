import type { SavedMedia } from '@/contracts'
import { m3uItemId, m3uSeriesId, mediaKey } from '@/domain/ids'

/**
 * Names a version 1 playlist entry the way the current playlist parser does, so a
 * favorite finds its entry again. Version 1 is frozen: these rules only change if the parser does.
 */

interface EpisodeMarker {
  season: number
  number: number
  before: string
  after: string
}

const EPISODE_MARKERS = [
  /(?<![\p{L}\p{N}])s(\d{1,3})[\s._-]*ep?(\d{1,4})(?:[\s-]*e\d{1,4})*(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(\d{1,2})x(\d{2})(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:saison|season)\s*(\d{1,3})[\s,._:|–-]*(?:[ée]pisode|ep\.?)\s*(\d{1,4})(?![\p{L}\p{N}])/iu,
]

function trimSeparators(text: string): string {
  return text.replace(/^[\s:|.,_–—-]+/, '').replace(/[\s:|,_–—([-]+$/, '')
}

function findMarker(title: string): EpisodeMarker | null {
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

/**
 * Version 1 started the title at the first comma, even inside an attribute:
 * `group-title="Films, VF",Le Phare` gave `VF",Le Phare`. An odd number of quotes gives it away.
 */
export function repairPlaylistTitle(title: string): string {
  let insideQuotes = title.split('"').length % 2 === 0
  if (!insideQuotes) return title
  for (let i = 0; i < title.length; i++) {
    if (title[i] === '"') insideQuotes = !insideQuotes
    else if (title[i] === ',' && !insideQuotes) return title.slice(i + 1).trim() || title
  }
  return title
}

/** `group` is the version 1 category id, a simplified form of the group name ("series_vf"). */
export function playlistMedia(url: string, title: string, group: string): SavedMedia {
  const path = new URL(url).pathname
  const id = m3uItemId(url, title)
  const ext = /\.([a-z0-9]{1,6})$/i.exec(path)?.[1].toLowerCase()
  const groupName = group.replace(/_/g, ' ')
  const kind = classify(path, ext, title, groupName)
  if (kind !== 'series') return { key: mediaKey(kind, id), kind, id, title, ...(ext ? { ext } : {}) }

  const marker = findMarker(title)
  return playlistEpisode({
    id,
    title: marker?.after || title,
    seriesTitle: marker ? marker.before || marker.after || groupName : title,
    season: marker?.season ?? 1,
    episode: marker?.number ?? 1,
    ext,
  })
}

export function playlistEpisode(fields: {
  id: string; title: string; seriesTitle: string; season?: number; episode?: number; ext?: string
}): SavedMedia {
  const seriesId = m3uSeriesId(fields.seriesTitle)
  return { ...fields, key: mediaKey('episode', fields.id, seriesId), kind: 'episode', seriesId }
}

function classify(path: string, ext: string | undefined, title: string, group: string): 'live' | 'movie' | 'series' {
  const folder = /\/(live|movie|series)\//i.exec(path)?.[1].toLowerCase()
  if (folder === 'live' || folder === 'movie' || folder === 'series') return folder
  if (/^\/+[^/]+\/+[^/]+\/+\d+$/.test(path) || ext === 'ts') return 'live'
  if (findMarker(title)) return 'series'
  if (ext === 'm3u8') return 'live'
  if (/\b(series?|saisons?|seasons?|tv shows?)\b/i.test(group)) return 'series'
  if (/^(mp4|mkv|avi|mov|webm|m4v|flv|wmv|mpg|mpeg)$/.test(ext ?? '')) return 'movie'
  return /\b(vod|films?|movies?|box office)\b/i.test(group) ? 'movie' : 'live'
}
