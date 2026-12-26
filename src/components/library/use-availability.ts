import type { CatalogItem, HistoryEntry, SavedMedia } from '@/contracts'
import type { RouteLocationNamedRaw, RouteLocationRaw } from 'vue-router'
import { detailRoute } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'

/** What favourites, folders and history keep, matched by id with the catalog of today. */
export function useAvailability() {
  const catalog = useCatalogStore()

  /** The series, for an episode. */
  function itemOf({ kind, id, seriesId }: SavedMedia): CatalogItem | undefined {
    return kind === 'episode' ? catalog.itemById('series', seriesId ?? '') : catalog.itemById(kind, id)
  }

  /** Only when the catalog is there: nothing is missing while it loads. */
  function isMissing(media: SavedMedia): boolean {
    const section = catalog.sections[media.kind === 'episode' ? 'series' : media.kind]
    return section.data !== null && !itemOf(media)
  }

  /** The list on screen, for "previous channel" and "next channel". */
  function channelsOf(list: readonly SavedMedia[]): CatalogItem[] {
    return list.flatMap((media) => (media.kind === 'live' ? itemOf(media) ?? [] : []))
  }

  return { itemOf, isMissing, channelsOf }
}

/** Page of a saved content. An episode opens its series on that very episode. */
export function savedRoute(media: SavedMedia): RouteLocationRaw {
  const route = detailRoute(media)
  return media.kind === 'episode' ? { ...(route as RouteLocationNamedRaw), state: { episode: media.id } } : route
}

/** Page of what was played. A series opens where it was left, which may have changed since. */
export function playedRoute({ media }: HistoryEntry): RouteLocationRaw {
  return media.kind === 'episode' && media.seriesId ? detailRoute({ kind: 'series', id: media.seriesId }) : detailRoute(media)
}
