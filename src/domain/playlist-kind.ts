import type { SectionKind } from '@/contracts'
import { findEpisodeMarker } from './media'

const SERIES_GROUP = /(?<!\p{L})(?:s[ée]ries?|saisons?|seasons?|tv[\s_-]shows?)(?!\p{L})/iu
// "Cinéma" and "UHD" are left out: they name channel groups as often as film groups.
const MOVIE_GROUP = /(?<!\p{L})(?:vod|films?|movies?|box[\s_-]office)(?!\p{L})/iu

/**
 * Whether a playlist entry is a channel, a film or an episode, from the most to the least certain sign.
 * Shared with the takeover of version 1, whose favorites must find their entry again.
 */
export function playlistKind(path: string, title: string, groupName: string): SectionKind {
  // The address of an Xtream server says what it is.
  const folder = /\/(live|movie|series)\//i.exec(path)?.[1].toLowerCase()
  if (folder) return folder as SectionKind
  // /<user>/<password>/<id> is a channel, whatever its title says.
  if (/^\/+[^/]+\/+[^/]+\/+\d+(?:\.(?:ts|m3u8))?$/i.test(path)) return 'live'

  if (findEpisodeMarker(title)) return 'series'
  const group = groupName.normalize('NFC')
  if (SERIES_GROUP.test(group)) return 'series'
  if (MOVIE_GROUP.test(group)) return 'movie'

  if (/\.(?:ts|m3u8)$/i.test(path)) return 'live'
  if (/\.(?:mp4|mkv|avi|mov|webm|m4v|flv|wmv|mpg|mpeg)$/i.test(path)) return 'movie'
  if (/\/(?:vod|film|movie)s?\//i.test(path)) return 'movie'
  return /\/(?:season|episode)s?\//i.test(path) ? 'series' : 'live'
}
