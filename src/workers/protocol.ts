import type { AppErrorCode, CatalogEpisode, CatalogItem, CatalogSection, SearchQuery, SearchResult, SectionKind } from '@/contracts'

/** `empty`: refused, nothing changed. `no_folders`: shown, but its folders are missing and none was known. */
export type SectionOutcome = 'complete' | 'no_folders' | 'empty'

export type CatalogResult = SearchResult | SectionOutcome | boolean | null

export type CatalogRequest =
  /** Gives a `SectionOutcome`. Without `categories`, the folders already known stay. */
  | { type: 'parse_section'; kind: SectionKind; categories: ArrayBuffer | null; streams: ArrayBuffer; secrets: string[]; refuseEmpty: boolean }
  | { type: 'parse_playlist'; bytes: ArrayBuffer; secrets: string[] }
  /** Sections kept on this computer. */
  | { type: 'read_cache'; accountId: string }
  | { type: 'write_cache'; accountId: string; kinds: SectionKind[] }
  | { type: 'search'; query: SearchQuery; favorites: string[]; hidden: Record<SectionKind, string[]> }

/** A section without its long lists, which are sent before it, piece by piece. */
export type SectionHead = Omit<CatalogSection, 'items' | 'm3uEpisodes'> & { hasEpisodes: boolean }

export type CatalogAnswer =
  | { type: 'items'; items: CatalogItem[] }
  | { type: 'episodes'; episodes: [string, CatalogEpisode[]][] }
  | { type: 'section'; head: SectionHead }
  | { type: 'done'; result: CatalogResult }
  | { type: 'failed'; error: { code: AppErrorCode; detail?: string } }

/** `id` ties the answers to their request. */
export type Numbered<T> = T & { id: number }
