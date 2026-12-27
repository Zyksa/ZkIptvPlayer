import type { CatalogEpisode, SavedMedia, SeriesDetail, WatchMark } from '@/contracts'
import { formatDuration } from '@/domain/duration'
import { findEpisode, nextEpisode } from '@/domain/episodes'
import { mediaKey } from '@/domain/ids'
import { episodeLabel, episodeToSavedMedia } from '@/domain/media'

export { findEpisode }

type Series = Pick<SavedMedia, 'id' | 'title' | 'poster'>

/** What the main button of a series does. */
export interface SeriesTarget {
  episode: SavedMedia
  /** Seconds. 0: from the beginning. */
  startAt: number
  /** The last episode of the series was seen to the end: the button starts all over again. */
  isOver: boolean
}

export interface SeriesProgress {
  /** Episode the history offers. */
  last: SavedMedia | undefined
  /**
   * The history has nothing after `last`, seen to the end: see `isLastEpisodeFinished`.
   * The mark alone does not tell it apart from an old viewing, when the series is watched again.
   */
  isLastFinished?: boolean
  mark(key: string): WatchMark | undefined
  resumePosition(key: string): number
}

/**
 * Episode to start: the one left halfway, the one after the last one seen, or the first one.
 * `seasons` is null while the list is loading: undefined then means "not known yet".
 */
export function seriesTarget(series: Series, seasons: SeriesDetail['seasons'] | null, progress: SeriesProgress): SeriesTarget | undefined {
  const { last, mark, resumePosition } = progress
  const isLastSeen = last !== undefined && (progress.isLastFinished ?? mark(last.key)?.finished === true)
  if (!seasons) return last && !isLastSeen ? { episode: last, startAt: resumePosition(last.key), isOver: false } : undefined

  const episodes = seasons.flatMap((season) => season.episodes)
  const toTarget = (episode: CatalogEpisode, startAt?: number): SeriesTarget => ({
    episode: episodeToSavedMedia(series, episode),
    startAt: startAt ?? resumePosition(mediaKey('episode', episode.id, series.id)),
    isOver: false,
  })

  if (last) {
    const found = findEpisode(episodes, last)
    if (found && !isLastSeen) return toTarget(found, resumePosition(last.key))
    // The provider may have added it since, or removed the one that was seen.
    const next = nextEpisode(episodes, last)
    if (next) return toTarget(next)
  }
  // Season 0 holds the specials.
  const first = episodes.find(({ season }) => season > 0) ?? episodes[0]
  return first && { ...toTarget(first, last ? 0 : undefined), isOver: last !== undefined }
}

/** "à 12 min", "à 1 h 05". Rounded down: nobody wants to miss a minute. */
export function formatResumePoint(seconds: number): string {
  return `à ${formatDuration(seconds < 60 ? seconds : Math.floor(seconds / 60) * 60)}`
}

/** "Reprendre S5 É5 à 12 min", "Lire S5 É6", "Revoir S1 É1". */
export function targetLabel({ episode: { season, episode }, startAt, isOver }: SeriesTarget): string {
  // An entry of version 1 only knows its season.
  const name = season !== undefined && episode !== undefined ? episodeLabel(season, episode) : ''
  const verb = startAt > 0 ? 'Reprendre' : isOver ? 'Revoir' : 'Lire'
  return [verb, name, startAt > 0 ? formatResumePoint(startAt) : ''].filter(Boolean).join(' ')
}
