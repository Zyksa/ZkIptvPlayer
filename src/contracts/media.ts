export type SectionKind = 'live' | 'movie' | 'series'
export type MediaKind = SectionKind | 'episode'
/** "live:12", "movie:12", "series:12", "episode:<seriesId>:<episodeId>". Unique dans un compte. */
export type MediaKey = string

/** Seule forme persistée d'un contenu. Jamais d'URL de lecture, jamais d'identifiant de compte. */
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
  /** Autres dossiers du même contenu, sans `categoryId`. Absent dans le cas courant. */
  otherCategoryIds?: string[]
  poster?: string
  /** Secondes Unix. */
  addedAt?: number
  /** Note du fournisseur sur 10. Absente si nulle ou non numérique. */
  rating?: number
  year?: number
  ext?: string
  number?: number
  epgId?: string
  /** M3U uniquement. Reste dans le catalogue, n'est jamais recopié dans SavedMedia. */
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
  /** M3U uniquement. */
  url?: string
}

export interface CatalogSection {
  kind: SectionKind
  items: CatalogItem[]
  categories: CatalogCategory[]
  /** Indices dans `items`, triés par nom (ordre français, nombres compris). */
  orderByName: Uint32Array
  /** Millisecondes Unix. */
  fetchedAt: number
  /** M3U, section "series" uniquement : épisodes par identifiant de série. */
  m3uEpisodes?: Record<string, CatalogEpisode[]>
  /** Le fournisseur n'a pas donné ses dossiers, et aucun n'était connu. À redemander. */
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
  /** Triées par numéro ; épisodes triés par numéro. */
  seasons: { number: number; name?: string; episodes: CatalogEpisode[] }[]
}

/** `startsAt` et `endsAt` en secondes Unix. */
export interface EpgProgram { title: string; description?: string; startsAt: number; endsAt: number }
