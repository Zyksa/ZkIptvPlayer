import { createPinia, setActivePinia } from 'pinia'
import { vi } from 'vitest'
import type { Account, CatalogEpisode, CatalogItem, PlaybackSources, SavedMedia, SectionKind, SeriesDetail } from '@/contracts'

/** Loads fresh modules, as a page reload does. What the browser stored stays. */
export async function openPage() {
  vi.resetModules()
  setActivePinia(createPinia())
  const [data, history, library, playback, queues, storage, sync] = await Promise.all([
    import('./account-data'), import('./history'), import('./library'), import('./playback'), import('./play-queues'),
    import('@/storage'), import('@/composables/useVlcSync'),
  ])
  return { ...data, ...history, ...library, ...playback, ...queues, ...sync, storage: storage.getStorage().storage }
}
export type Page = Awaited<ReturnType<typeof openPage>>

export function signIn(page: Page, username = 'demo', remember = true): Account {
  const account = page.storage.saveAccount(
    { kind: 'xtream', server: 'http://provider.example', username, password: 'zk-secret' }, { remember })
  page.openAccountData(account)
  return account
}

export function item(kind: SectionKind, id: string, title = `${kind} ${id}`): CatalogItem {
  return { id, kind, title, categoryId: '1' }
}

export function media(kind: SectionKind, id: string): SavedMedia {
  return { key: `${kind}:${id}`, kind, id, title: `${kind} ${id}` }
}

/** Episode ids follow each other across seasons, from 1. */
export function seriesDetail(count: number, perSeason = 10): SeriesDetail {
  const seasons: SeriesDetail['seasons'] = []
  for (let index = 0; index < count; index++) {
    const season = Math.floor(index / perSeason) + 1
    const episode: CatalogEpisode = { id: String(index + 1), season, number: (index % perSeason) + 1, title: `Chapitre ${index + 1}` }
    if (!seasons[season - 1]) seasons.push({ number: season, episodes: [] })
    seasons[season - 1].episodes.push(episode)
  }
  return { seasons }
}

export function episode(number: number, perSeason = 10): SavedMedia {
  return {
    key: `episode:7:${number}`, kind: 'episode', id: String(number), title: `Chapitre ${number}`,
    seriesId: '7', seriesTitle: 'Les Falaises',
    season: Math.floor((number - 1) / perSeason) + 1, episode: ((number - 1) % perSeason) + 1,
  }
}

export function createSources(episodeCount = 12) {
  return {
    itemById: vi.fn((kind: SectionKind, id: string) => item(kind, id, kind === 'series' ? 'Les Falaises' : undefined)),
    seriesDetail: vi.fn(async (_id: string) => seriesDetail(episodeCount)),
  } satisfies PlaybackSources
}
