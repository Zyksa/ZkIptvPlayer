import type { SectionKind, SortOption } from '@/contracts'

interface KindText {
  /** Name of the screen. */
  title: string
  /** Name of the group in the search results. */
  group: string
  one: string
  many: string
  none: string
  /** After "L'actualisation" or "Le chargement". */
  of: string
  all: string
  /** After "Voir" or "Impossible de charger". */
  browse: string
}

export const KIND_TEXT: Record<SectionKind, KindText> = {
  live: { title: 'TV en direct', group: 'Chaînes', one: 'chaîne', many: 'chaînes', none: 'Aucune chaîne', of: 'des chaînes', all: 'toutes les chaînes', browse: 'les chaînes' },
  movie: { title: 'Films', group: 'Films', one: 'film', many: 'films', none: 'Aucun film', of: 'des films', all: 'tous les films', browse: 'les films' },
  series: { title: 'Séries', group: 'Séries', one: 'série', many: 'séries', none: 'Aucune série', of: 'des séries', all: 'toutes les séries', browse: 'les séries' },
}

export const SORT_LABEL: Record<SortOption | 'relevance', string> = {
  relevance: 'Pertinence', name_asc: 'Nom A-Z', name_desc: 'Nom Z-A', recent: 'Ajouts récents', rating: 'Note',
}

/** Orders that mean something for these sections. Channels have no rating, nor do most playlists. */
export function sortsOf(kinds: readonly SectionKind[], hasRatings: (kind: SectionKind) => boolean): SortOption[] {
  const isRated = kinds.some((kind) => kind !== 'live' && hasRatings(kind))
  return ['name_asc', 'name_desc', 'recent', ...(isRated ? ['rating' as const] : [])]
}

export const formatCount = (count: number) => count.toLocaleString('fr-FR')

/** "1 film", "6 500 films". */
export function countOf(count: number, { one, many }: { one: string; many: string }): string {
  return `${formatCount(count)}\u00a0${count > 1 ? many : one}`
}

/** « phare », never cut from its quotation marks at the end of a line. */
export const quoted = (text: string) => `«\u00a0${text}\u00a0»`
