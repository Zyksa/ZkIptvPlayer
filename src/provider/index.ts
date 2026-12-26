import type { Account, CatalogEpisode, CatalogItem, SavedMedia } from '@/contracts'

/** Placeholder: playback URLs are still built by the legacy services. */
export function resolveStreamUrl(_account: Account, _media: SavedMedia, _item?: CatalogItem | CatalogEpisode): string {
  throw new Error('resolveStreamUrl is not implemented yet')
}
