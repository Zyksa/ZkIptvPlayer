import type { CatalogEpisode, SavedMedia, SeriesDetail, WatchMark } from '@/contracts'
import { formatDuration } from '@/domain/duration'
import { mediaKey } from '@/domain/ids'
import { episodeLabel, episodeToSavedMedia } from '@/domain/media'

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
  mark(key: string): WatchMark | undefined
  resumePosition(key: string): number
}

/** The episode in the list, even if the provider gave it another id since. */
export function findEpisode(episodes: readonly CatalogEpisode[], media: SavedMedia): CatalogEpisode | undefined {
  return episodes.find(({ id }) => id === media.id)
    ?? episodes.find(({ season, number }) => season === media.season && number === media.episode)
}

const isAfter = (episode: CatalogEpisode, { season = 0, episode: number = 0 }: SavedMedia) =>
  episode.season > season || (episode.season === season && episode.number > number)

/**
 * Episode to start: the one left halfway, the one after the last one seen, or the first one.
 * `seasons` is null while the list is loading: undefined then means "not known yet".
 */
export function seriesTarget(series: Series, seasons: SeriesDetail['seasons'] | null, progress: SeriesProgress): SeriesTarget | undefined {
  const { last, mark, resumePosition } = progress
  const isLastSeen = last !== undefined && mark(last.key)?.finished === true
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
    const next = found ? episodes[episodes.indexOf(found) + 1] : episodes.find((episode) => isAfter(episode, last))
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
