// Every internal address is built and read here, so that screens never write one by hand.
import type { LocationQuery, RouteLocationRaw } from 'vue-router'
import type { MediaKind, SectionKind, SortOption } from '@/contracts'

export const SECTION_ROUTES = { live: 'live', movie: 'movies', series: 'series' } as const satisfies Record<SectionKind, string>

/** Tab of the search page. "folders" are the folders of the provider. */
export type SearchType = SectionKind | 'folders'
const SEARCH_WORDS: Record<SearchType, string> = { live: 'tv', movie: 'films', series: 'series', folders: 'dossiers' }

const SORTS: readonly SortOption[] = ['name_asc', 'name_desc', 'rating', 'recent']

/** First value of a parameter. Undefined when it is missing or empty. */
export function queryText(query: LocationQuery, name: string): string | undefined {
  const value = query[name]
  return (Array.isArray(value) ? value[0] : value) || undefined
}

/** `folder`: a folder of the provider. Left out: "Tous". */
export function sectionRoute(kind: SectionKind, { folder, sort }: { folder?: string; sort?: SortOption } = {}): RouteLocationRaw {
  return { name: SECTION_ROUTES[kind], query: { dossier: folder, tri: sort } }
}

/** Page of a film or a series. An episode leads to its season, and a channel, which has no page, to the list of channels. */
export function detailRoute(
  { kind, id, seriesId, season }: { kind: MediaKind; id: string; seriesId?: string; season?: number },
): RouteLocationRaw {
  if (kind === 'live') return sectionRoute('live')
  if (kind === 'movie') return { name: 'movie', params: { id } }
  const series = kind === 'series' ? id : seriesId
  if (!series) return sectionRoute('series')
  return { name: 'series-detail', params: { id: series }, query: { saison: season } }
}

/** `folder` only means something together with `type`: two sections can use the same folder id. */
export function searchRoute(text: string, { type, folder }: { type?: SearchType; folder?: string } = {}): RouteLocationRaw {
  return { name: 'search', query: { q: text || undefined, type: type && SEARCH_WORDS[type], dans: folder } }
}

/** One of the user's own folders. */
export function folderRoute(id: string): RouteLocationRaw {
  return { name: 'folder', params: { id } }
}

export function readSectionQuery(query: LocationQuery): { folder?: string; sort?: SortOption } {
  return { folder: queryText(query, 'dossier'), sort: SORTS.find((sort) => sort === queryText(query, 'tri')) }
}

export function readSearchQuery(query: LocationQuery): { text: string; type?: SearchType; folder?: string } {
  const word = queryText(query, 'type')
  const type = (Object.keys(SEARCH_WORDS) as SearchType[]).find((candidate) => SEARCH_WORDS[candidate] === word)
  return { text: queryText(query, 'q') ?? '', type, folder: queryText(query, 'dans') }
}

export function readSeason(query: LocationQuery): number | undefined {
  const text = queryText(query, 'saison')
  return text !== undefined && /^\d{1,4}$/.test(text) ? Number(text) : undefined
}
