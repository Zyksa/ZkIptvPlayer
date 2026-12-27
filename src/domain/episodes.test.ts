import { describe, expect, it } from 'vitest'
import type { CatalogEpisode } from '@/contracts'
import { findEpisode, followingEpisodes, nextEpisode } from './episodes'
import { episodeToSavedMedia } from './media'

/** "1-2 VF": season 1, episode 2, with this title. The id is the whole text. */
const list = (...texts: string[]): CatalogEpisode[] => texts.map((id) => {
  const [, season, number, title] = /^(\d+)-(\d+) ?(.*)$/.exec(id)!
  return { id, season: Number(season), number: Number(number), title: title || `Épisode ${number}` }
})
const saved = (text: string) => episodeToSavedMedia({ id: '7', title: 'Les Marées' }, list(text)[0])
/** Every episode proposed one after the other, starting with the first given. */
function chain(episodes: CatalogEpisode[], from: string): string[] {
  const ids = [from]
  for (let next = nextEpisode(episodes, saved(from)); next && ids.length < 20; next = nextEpisode(episodes, saved(next.id))) ids.push(next.id)
  return ids
}

describe('nextEpisode', () => {
  it('goes from one season to the next', () => {
    expect(chain(list('1-1', '1-2', '2-1'), '1-1')).toEqual(['1-1', '1-2', '2-1'])
  })

  it('skips the other versions of the same episode, and stays in the version being watched', () => {
    const both = list('1-1 VF', '1-1 VOSTFR', '1-2 VF', '1-2 VOSTFR', '2-1 VOSTFR', '2-1 VF', '2-2 VF', '2-2 VOSTFR')
    expect(chain(both, '1-1 VF')).toEqual(['1-1 VF', '1-2 VF', '2-1 VF', '2-2 VF'])
    expect(chain(both, '1-1 VOSTFR')).toEqual(['1-1 VOSTFR', '1-2 VOSTFR', '2-1 VOSTFR', '2-2 VOSTFR'])
    const qualities = list('1-1 Le départ (HD)', '1-1 Le départ (FHD)', '1-2 Le phare (HD)', '1-2 Le phare (FHD)')
    expect(chain(qualities, '1-1 Le départ (FHD)')).toEqual(['1-1 Le départ (FHD)', '1-2 Le phare (FHD)'])
  })

  it('takes the first version when the title does not tell, or when this one stops', () => {
    expect(chain(list('1-1 A', '1-1 B', '1-2 C', '1-2 D'), '1-1 B')).toEqual(['1-1 B', '1-2 C'])
    expect(chain(list('1-1 VF', '1-1 VOSTFR', '1-2 VOSTFR'), '1-1 VF')).toEqual(['1-1 VF', '1-2 VOSTFR'])
  })

  it.each([
    [['1-1 FR', '1-1 EN', '1-2 FR', '1-2 EN'], ['1-1 FR', '1-2 FR']],
    [['1-1 720p HDTV x264-LOL', '1-1 1080p WEB-DL H264-NTb', '1-2 720p HDTV x264-LOL', '1-2 1080p WEB-DL H264-NTb'], ['1-1 720p HDTV x264-LOL', '1-2 720p HDTV x264-LOL']],
    [['1-1 Le départ', '1-1 The departure VOSTFR', '1-2 Le phare', '1-2 The lighthouse VOSTFR'], ['1-1 Le départ', '1-2 Le phare']],
  ])('never plays an episode twice, whatever its versions are called: %j', (titles, expected) => {
    expect(chain(list(...titles), titles[0])).toEqual(expected)
  })

  it('needs two named parts to see two episodes', () => {
    const both = list('1-4 VOSTFR', '1-5 Le procès (1re partie) VF', '1-5 The Trial, Part 1 VOSTFR', '1-6 Le procès (2e partie) VF', '1-6 The Trial, Part 2 VOSTFR')
    expect(chain(both, '1-4 VOSTFR')).toEqual(['1-4 VOSTFR', '1-5 The Trial, Part 1 VOSTFR', '1-6 The Trial, Part 2 VOSTFR'])
  })

  it('skips nothing in a season under one number, whatever the quality of each episode', () => {
    const season = list('1-1 1080p', '1-1 720p', '1-1 1080p', '1-1 720p', '1-1 720p').map((episode, index) => ({ ...episode, id: `${index}` }))
    const first = episodeToSavedMedia({ id: '7', title: 'Les Marées' }, season[0])
    expect(followingEpisodes(season, first).map(({ id }) => id)).toEqual(['1', '2', '3', '4'])
  })

  it('knows the versions of a season with a single episode', () => {
    expect(chain(list('1-1 VF', '1-1 VOSTFR', '2-1 VF', '2-1 VOSTFR', '2-2 VF', '2-2 VOSTFR'), '1-1 VOSTFR')).toEqual(['1-1 VOSTFR', '2-1 VOSTFR', '2-2 VOSTFR'])
  })

  it('comes back to the language that was started, when an episode only exists in another one', () => {
    const episodes = list('1-1 VF', '1-1 VOSTFR', '1-2 VF', '1-3 VF', '1-3 VOSTFR', '1-4 VF', '1-4 VOSTFR')
    expect(followingEpisodes(episodes, saved('1-1 VOSTFR')).map(({ id }) => id)).toEqual(['1-2 VF', '1-3 VOSTFR', '1-4 VOSTFR'])
  })

  it('puts the language before the quality', () => {
    expect(nextEpisode(list('1-1 VOSTFR', '1-2 VF', '1-2 VOSTFR FHD 1080p'), saved('1-1 VOSTFR'))?.id).toBe('1-2 VOSTFR FHD 1080p')
    expect(nextEpisode(list('1-1 VF HD', '1-2 VOSTFR HD', '1-2 VF FHD'), saved('1-1 VF HD'))?.id).toBe('1-2 VF FHD')
    const translated = list('1-1 Le départ VF', '1-1 The departure VOSTFR', '1-2 Le phare VF', '1-2 The lighthouse VOSTFR')
    expect(chain(translated, '1-1 The departure VOSTFR')).toEqual(['1-1 The departure VOSTFR', '1-2 The lighthouse VOSTFR'])
  })

  it('plays every part of an episode cut in two under the same number', () => {
    const parts = list('1-9 Le phare', '1-10 Finale, partie 1', '1-10 Finale, partie 2', '2-1 Le retour')
    expect(chain(parts, '1-9 Le phare')).toEqual(['1-9 Le phare', '1-10 Finale, partie 1', '1-10 Finale, partie 2', '2-1 Le retour'])
    const both = list('1-9', '1-10 Partie 1 VF', '1-10 Partie 2 VF', '1-10 Partie 1 VOSTFR', '1-10 Partie 2 VOSTFR')
    expect(chain(both, '1-10 Partie 1 VOSTFR')).toEqual(['1-10 Partie 1 VOSTFR', '1-10 Partie 2 VOSTFR'])
    expect(chain(both, '1-10 Partie 1 VF')).toEqual(['1-10 Partie 1 VF', '1-10 Partie 2 VF'])
    const translated = list('1-9', '1-10 Partie 1 VF', '1-10 Partie 2 VF', '1-10 Part I VOSTFR', '1-10 Part II VOSTFR')
    expect(chain(translated, '1-10 Part I VOSTFR')).toEqual(['1-10 Part I VOSTFR', '1-10 Part II VOSTFR'])
  })

  it('follows the order of the list in a season where every episode has the same number', () => {
    expect(chain(list('1-1 A', '1-1 B', '1-1 C', '2-1 D'), '1-1 A')).toEqual(['1-1 A', '1-1 B', '1-1 C', '2-1 D'])
  })

  it('finds what comes after an episode that was removed, in the same version', () => {
    const left = list('1-1 VF', '1-3 VOSTFR', '1-3 VF')
    expect(nextEpisode(left, saved('1-2 VF'))?.id).toBe('1-3 VF')
    expect(nextEpisode(left, saved('1-4 VF'))).toBeUndefined()
  })
})

describe('findEpisode', () => {
  it('prefers the id, then the same number in the same version', () => {
    const episodes = list('1-1 VF', '1-1 VOSTFR', '1-2 VF')
    expect(findEpisode(episodes, saved('1-1 VOSTFR'))?.id).toBe('1-1 VOSTFR')
    expect(findEpisode(episodes, { ...saved('1-1 VOSTFR'), id: 'old' })?.id).toBe('1-1 VOSTFR')
    expect(findEpisode(episodes, saved('1-3 VF'))).toBeUndefined()
  })

  it('goes by the title when every episode has the same number', () => {
    expect(findEpisode(list('1-1 Le départ', '1-1 Le phare'), { ...saved('1-1 Le phare'), id: 'old' })?.id).toBe('1-1 Le phare')
  })
})
