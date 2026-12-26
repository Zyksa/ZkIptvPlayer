import { describe, expect, it } from 'vitest'
import type { CatalogEpisode, CatalogItem } from '@/contracts'
import { cleanEpisodeTitle, episodeLabel, episodeToSavedMedia, findEpisodeMarker, toSavedMedia } from './media'

const secretUrl = 'http://tv.example/movie/user/zk-secret/12.mkv'

describe('saved media', () => {
  it('keeps the known fields only, never the stream URL', () => {
    const item: CatalogItem = {
      id: '12', kind: 'movie', title: 'Le Phare', categoryId: '3', poster: 'http://img.example/12.jpg', ext: 'mkv', rating: 7, url: secretUrl,
    }
    expect(toSavedMedia(item)).toEqual({
      key: 'movie:12', kind: 'movie', id: '12', title: 'Le Phare', poster: 'http://img.example/12.jpg', ext: 'mkv',
    })
  })

  it('links an episode to its series', () => {
    const series: CatalogItem = { id: '7', kind: 'series', title: 'Les Marées', categoryId: '1' }
    const episode: CatalogEpisode = { id: '99', season: 1, number: 3, title: 'Le départ', ext: 'mp4', image: 'http://img.example/e.jpg', url: secretUrl }
    const saved = episodeToSavedMedia(series, episode)
    expect(saved).toEqual({
      key: 'episode:7:99', kind: 'episode', id: '99', title: 'Le départ', poster: 'http://img.example/e.jpg', ext: 'mp4',
      seriesId: '7', seriesTitle: 'Les Marées', season: 1, episode: 3,
    })
    expect(episodeToSavedMedia({ ...series, poster: 'http://img.example/s.jpg' }, episode).poster).toBe('http://img.example/s.jpg')
  })

  it('writes the episode label', () => {
    expect(episodeLabel(1, 3)).toBe('S1 É3')
  })
})

describe('findEpisodeMarker', () => {
  it.each([
    ['Les Marées S01E02', 1, 2, 'Les Marées', ''],
    ['Les Marées - s1 e2 - Le départ', 1, 2, 'Les Marées', 'Le départ'],
    ['Les Marées S01.E02', 1, 2, 'Les Marées', ''],
    ['Les Marées 1x02 Le départ', 1, 2, 'Les Marées', 'Le départ'],
    ['Les Marées Saison 1 Épisode 2', 1, 2, 'Les Marées', ''],
    ['Les Marées, saison 1 - E\u0301pisode 2 : Le départ', 1, 2, 'Les Marées', 'Le départ'],
    ['Приливы S02E11', 2, 11, 'Приливы', ''],
    ['Les Marées S01E01-E02', 1, 1, 'Les Marées', ''],
  ])('reads %s', (title, season, number, before, after) => {
    expect(findEpisodeMarker(title)).toEqual({ season, number, before, after })
  })

  it.each(['Galaxy S24', 'Galaxy S24 Edition', 'Relais 4x100', 'Format 16x9', '1920x1080', 'Saison 2', 'Les 4 saisons', 'Ocean11', 'Maps01e02x'])(
    'does not take %s for an episode',
    (title) => { expect(findEpisodeMarker(title)).toBeNull() },
  )
})

describe('cleanEpisodeTitle', () => {
  it.each([
    ['Épisode 1 : Épisode 1', 1, '', 'Épisode 1'],
    ['Episode 1: Le départ', 1, '', 'Le départ'],
    ['Les Marées - S01E04 - Le départ', 4, 'Les Marées', 'Le départ'],
    ['Les Marées - Le départ.mkv', 4, 'Les Marées', 'Le départ'],
    ['Les Marées', 4, 'Les Marées', 'Épisode 4'],
    ['Lostalgie', 4, 'Lost', 'Lostalgie'],
    ['Lost in time', 4, 'Lost', 'Lost in time'],
    ['Épisode 10 ans après', 1, '', 'Épisode 10 ans après'],
    ['Episode 12', 2, '', 'Episode 12'],
    ['', 5, '', 'Épisode 5'],
    ['Est-ce la fin ?', 5, '', 'Est-ce la fin ?'],
  ])('cleans "%s"', (title, number, series, expected) => {
    expect(cleanEpisodeTitle(title, number, series)).toBe(expected)
  })
})
