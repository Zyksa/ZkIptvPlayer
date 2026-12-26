import { AppError, type Account, type CatalogEpisode, type CatalogItem, type SavedMedia } from '@/contracts'

const FOLDERS = { live: 'live', movie: 'movie', episode: 'series' } as const
const DEFAULT_EXTENSIONS = { live: 'ts', movie: 'mp4', episode: 'mp4' } as const

/**
 * Address to play, built at the last moment and never saved: it holds the password.
 * A playlist account needs `item`, taken from the current catalog; without it, `not_in_playlist` is thrown.
 */
export function resolveStreamUrl(account: Account, media: SavedMedia, item?: CatalogItem | CatalogEpisode): string {
  if (account.kind === 'm3u') {
    if (!item?.url) throw new AppError('not_in_playlist')
    return item.url
  }
  if (media.kind === 'series') throw new AppError('unknown', 'a series has no stream of its own')
  if (!account.password) throw new AppError('bad_credentials')

  const known = item?.ext ?? media.ext ?? ''
  const ext = media.kind !== 'live' && /^[a-z0-9]{1,6}$/i.test(known) ? known : DEFAULT_EXTENSIONS[media.kind]
  const path = [FOLDERS[media.kind], account.username, account.password, media.id].map(encodeURIComponent).join('/')
  return `${account.server}/${path}.${ext}`
}
