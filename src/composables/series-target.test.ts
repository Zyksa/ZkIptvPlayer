import { describe, expect, it } from 'vitest'
import type { SavedMedia, SeriesDetail, WatchMark } from '@/contracts'
import { episodeToSavedMedia } from '@/domain/media'
import { formatResumePoint, seriesTarget, targetLabel } from './series-target'

const series = { id: '7', title: 'Les Marées' }
const season = (number: number, count = 3): SeriesDetail['seasons'][number] => ({
  number,
  episodes: Array.from({ length: count }, (_, index) => ({
    id: `${number}-${index + 1}`, season: number, number: index + 1, title: `Titre ${index + 1}`,
  })),
})
const saved = (id: string, number: number, episode: number): SavedMedia =>
  episodeToSavedMedia(series, { id, season: number, number: episode, title: `Titre ${episode}` })
const seen: WatchMark = { position: 2_700, duration: 2_700, finished: true, updatedAt: 1 }

function labelOf(seasons: SeriesDetail['seasons'] | null, last?: SavedMedia, marks: Record<string, WatchMark> = {}) {
  const target = seriesTarget(series, seasons, {
    last,
    mark: (key) => marks[key],
    resumePosition: (key) => (marks[key] && !marks[key].finished ? marks[key].position : 0),
  })
  return target && targetLabel(target)
}

describe('seriesTarget', () => {
  it('starts with the first episode, not with the specials', () => {
    expect(labelOf([season(0), season(1)])).toBe('Lire S1 É1')
    expect(labelOf([season(0)])).toBe('Lire S0 É1')
    expect(labelOf([])).toBeUndefined()
    expect(labelOf(null)).toBeUndefined()
  })

  it('resumes the last episode, even before the list is there', () => {
    const last = saved('5-2', 5, 2)
    const marks = { [last.key]: { position: 750, duration: 2_700, finished: false, updatedAt: 1 } }
    expect(labelOf(null, last, marks)).toBe('Reprendre S5 É2 à 12 min')
    expect(labelOf([season(4), season(5)], last, marks)).toBe('Reprendre S5 É2 à 12 min')
    expect(labelOf(null, last)).toBe('Lire S5 É2')
  })

  it('goes on with the next episode, then with the next season', () => {
    const seasons = [season(4), season(5)]
    const inside = saved('4-2', 4, 2)
    const end = saved('4-3', 4, 3)
    expect(labelOf(seasons, inside, { [inside.key]: seen })).toBe('Lire S4 É3')
    expect(labelOf(seasons, end, { [end.key]: seen })).toBe('Lire S5 É1')
    // Which one comes next is only known with the list.
    expect(labelOf(null, end, { [end.key]: seen })).toBeUndefined()
  })

  it('does not skip an episode already seen when the series is watched again', () => {
    const last = saved('5-2', 5, 2)
    const progress = { last, mark: () => seen, resumePosition: () => 0 }
    expect(targetLabel(seriesTarget(series, [season(5)], { ...progress, isLastFinished: false })!)).toBe('Lire S5 É2')
    expect(targetLabel(seriesTarget(series, null, { ...progress, isLastFinished: false })!)).toBe('Lire S5 É2')
    expect(targetLabel(seriesTarget(series, [season(5)], { ...progress, isLastFinished: true })!)).toBe('Lire S5 É3')
  })

  it('offers the next number after an episode listed in two versions', () => {
    const episodes = ['VF', 'VOSTFR'].flatMap((title) => [1, 2].map((number) => ({ id: `${number}${title}`, season: 1, number, title })))
    const last = episodeToSavedMedia(series, episodes[0])
    const sorted = [{ number: 1, episodes: episodes.sort((a, b) => a.number - b.number) }]
    expect(seriesTarget(series, sorted, { last, mark: () => seen, resumePosition: () => 0 })?.episode.id).toBe('2VF')
  })

  it('offers to start again once everything is over, until a new episode comes', () => {
    const last = saved('5-3', 5, 3)
    const marks = { [last.key]: seen, 'episode:7:4-1': { ...seen, finished: false, position: 60 } }
    expect(labelOf([season(4), season(5)], last, marks)).toBe('Revoir S4 É1')
    expect(labelOf([season(4), season(5, 4)], last, marks)).toBe('Lire S5 É4')
  })

  it('survives new ids and removed episodes', () => {
    const renamed = saved('old', 5, 2)
    expect(labelOf([season(5)], renamed, { [renamed.key]: { ...seen, finished: false, position: 90 } })).toBe('Reprendre S5 É2 à 1 min')
    const removed = saved('old', 4, 9)
    expect(labelOf([season(4), season(5)], removed)).toBe('Lire S5 É1')
  })

  it('does without the number that version 1 did not keep', () => {
    const { episode: _episode, ...last } = saved('5-2', 5, 2)
    expect(labelOf(null, last)).toBe('Lire')
    expect(labelOf([season(5)], last)).toBe('Lire S5 É2')
  })
})

it('rounds the resume point down', () => {
  expect([45, 60, 119, 779, 3_900].map(formatResumePoint)).toEqual(['à 45 s', 'à 1 min', 'à 1 min', 'à 12 min', 'à 1 h 05'])
})
