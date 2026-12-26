import type { SectionKind } from '@/contracts'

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
  /** After "Parcourir" or "Impossible de charger". */
  browse: string
}

export const KIND_TEXT: Record<SectionKind, KindText> = {
  live: { title: 'TV en direct', group: 'Chaînes', one: 'chaîne', many: 'chaînes', none: 'Aucune chaîne', of: 'des chaînes', all: 'toutes les chaînes', browse: 'les chaînes' },
  movie: { title: 'Films', group: 'Films', one: 'film', many: 'films', none: 'Aucun film', of: 'des films', all: 'tous les films', browse: 'les films' },
  series: { title: 'Séries', group: 'Séries', one: 'série', many: 'séries', none: 'Aucune série', of: 'des séries', all: 'toutes les séries', browse: 'les séries' },
}

export const formatCount = (count: number) => count.toLocaleString('fr-FR')

/** "1 film", "6 500 films". */
export function countOf(count: number, { one, many }: { one: string; many: string }): string {
  return `${formatCount(count)}\u00a0${count > 1 ? many : one}`
}

/** « phare », never cut from its quotation marks at the end of a line. */
export const quoted = (text: string) => `«\u00a0${text}\u00a0»`
