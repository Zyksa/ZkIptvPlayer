import type { CatalogItem, MediaKind, SavedMedia } from '@/contracts'
import { episodeLabel, toSavedMedia } from '@/domain/media'

/** Cards accept what the catalog gives as well as what favourites, folders and history keep. */
export type MediaSource = CatalogItem | SavedMedia

export const asSavedMedia = (source: MediaSource): SavedMedia => ('key' in source ? source : toSavedMedia(source))

export const KIND_LABEL: Record<MediaKind, string> = { live: 'Chaîne', movie: 'Film', series: 'Série', episode: 'Épisode' }

export interface MediaText {
  /** For an episode, the title of its series. */
  title: string
  /** "S1 É3" */
  episode?: string
  episodeTitle?: string
}

export function describe({ kind, title, seriesTitle, season, episode }: SavedMedia): MediaText {
  if (kind !== 'episode') return { title }
  const label = season !== undefined && episode !== undefined ? episodeLabel(season, episode) : undefined
  return {
    title: seriesTitle || title,
    ...(label ? { episode: label } : {}),
    ...(seriesTitle && title !== seriesTitle ? { episodeTitle: title } : {}),
  }
}

/** For a notification: provider titles can take three lines. */
export function shortTitle(media: SavedMedia): string {
  const { title, episode } = describe(media)
  const text = title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title
  return episode ? `${text}, ${episode}` : text
}
