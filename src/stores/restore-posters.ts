import type { SavedMedia } from '@/contracts'
import { activeAccount, activeData, changeActiveData } from './account-data'
import { useCatalogStore } from './catalog'

/**
 * An export leaves out the pictures, since their address can name the provider. The catalog gives them
 * back, now or once it has been downloaded: a file is often imported on a new computer, before the end
 * of the first download.
 */
export function restorePosters(): void {
  const catalog = useCatalogStore()
  if (!catalog.account || catalog.account.id !== activeAccount.value?.id) return

  const posterOf = ({ kind, id, seriesId }: SavedMedia) =>
    (kind === 'episode' ? catalog.itemById('series', seriesId ?? '') : catalog.itemById(kind, id))?.poster
  const isFound = (media: SavedMedia) => !media.poster && posterOf(media) !== undefined
  const { favorites, folders, history } = activeData.value
  if (![...favorites, ...folders.flatMap(({ items }) => items), ...history.map(({ media }) => media)].some(isFound)) return

  const complete = (media: SavedMedia): SavedMedia => (isFound(media) ? { ...media, poster: posterOf(media) } : media)
  changeActiveData((data) => ({
    ...data,
    favorites: data.favorites.map(complete),
    folders: data.folders.map((folder) => ({ ...folder, items: folder.items.map(complete) })),
    history: data.history.map((entry) => ({ ...entry, media: complete(entry.media) })),
  }))
}
