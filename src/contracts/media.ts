export type SectionKind = 'live' | 'movie' | 'series'
export type MediaKind = SectionKind | 'episode'
/** "live:12", "movie:12", "series:12", "episode:<seriesId>:<episodeId>". Unique within an account. */
export type MediaKey = string

/** The only form of a content that is saved. Never a playback address, never a credential. */
export interface SavedMedia {
  key: MediaKey
  kind: MediaKind
  id: string
  title: string
  poster?: string
  ext?: string
  seriesId?: string
  seriesTitle?: string
  season?: number
  episode?: number
}

export interface CatalogItem {
  id: string
  kind: SectionKind
  title: string
  categoryId: string
  /** Other folders of the same content, without `categoryId`. Usually missing. */
  otherCategoryIds?: string[]
  poster?: string
  /** Unix seconds. */
  addedAt?: number
  /** Rating of the provider, out of 10. Missing when zero or not a number. */
  rating?: number
  year?: number
  ext?: string
  number?: number
  epgId?: string
  /** M3U only. Stays in the catalog, never copied into SavedMedia. */
  url?: string
}

export interface CatalogCategory { id: string; name: string; count: number }

export interface CatalogEpisode {
  id: string
  season: number
  number: number
  title: string
  ext?: string
  durationSec?: number
  plot?: string
  image?: string
  /** M3U only. */
  url?: string
}

export interface CatalogSection {
  kind: SectionKind
  items: CatalogItem[]
  categories: CatalogCategory[]
  /** Indices in `items`, sorted by name (French order, numbers included). */
  orderByName: Uint32Array
  /** Unix milliseconds. */
  fetchedAt: number
  /** M3U, "series" section only: episodes by series id. */
  m3uEpisodes?: Record<string, CatalogEpisode[]>
  /** The provider did not give its folders, and none was known. To be asked for again. */
  foldersMissing?: true
}

export interface MediaDetailBase {
  plot?: string
  genre?: string
  director?: string
  cast?: string
  releaseDate?: string
  year?: number
  rating?: number
  poster?: string
}
export interface MovieDetail extends MediaDetailBase {
  durationSec?: number
  ext?: string
  videoCodec?: string
  audioCodec?: string
}
export interface SeriesDetail extends MediaDetailBase {
  /** Sorted by number, and so are the episodes. */
  seasons: { number: number; name?: string; episodes: CatalogEpisode[] }[]
}

/** `startsAt` and `endsAt` are in Unix seconds. */
export interface EpgProgram { title: string; description?: string; startsAt: number; endsAt: number }
