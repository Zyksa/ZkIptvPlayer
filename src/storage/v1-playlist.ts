import type { SavedMedia } from '@/contracts'
import { m3uItemId, m3uSeriesId, mediaKey } from '@/domain/ids'
import { findEpisodeMarker } from '@/domain/media'
import { playlistKind } from '@/domain/playlist-kind'

/**
 * Names a version 1 playlist entry the way the current playlist parser does, so a
 * favorite finds its entry again.
 */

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
  const kind = playlistKind(path, title, groupName)
  if (kind !== 'series') return { key: mediaKey(kind, id), kind, id, title, ...(ext ? { ext } : {}) }

  const marker = findEpisodeMarker(title)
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
