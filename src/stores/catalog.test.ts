import { createPinia, setActivePinia } from 'pinia'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isReactive } from 'vue'
import { AppError, type AccountDraft, type CatalogItem, type CatalogSources, type CatalogStore, type SectionKind } from '@/contracts'
import { reportServer } from '@/platform/server-return'
import { startTestPlatform, type TestPlatform } from '@/provider/test-support'
import { buildSection } from '@/domain/section'
import type { LocalStorage } from '@/storage'
import { FakeBrowser } from '@/storage/test-support'
import { fakeWorkerClass } from '@/workers/test-support'

const environment = vi.hoisted(() => ({ platform: null as unknown, storage: null as unknown }))
vi.mock('@/platform', () => ({ getPlatform: () => environment.platform }))
vi.mock('@/storage', async (original) => ({ ...await original<object>(), getStorage: () => environment.storage }))

import { configureCatalog, useCatalogStore } from './catalog'
import { useEpgStore } from './epg'

let app: TestPlatform
let browser: FakeBrowser
const updates: (string | null)[] = []

const sourcesWith = (changes: Partial<CatalogSources> = {}): CatalogSources => ({
  hiddenCategories: () => ({ live: [], movie: [], series: [] }), favoriteKeys: () => [], showEpg: () => true, ...changes,
})
const hiding = (kind: SectionKind, ids: string[]) =>
  configureCatalog(sourcesWith({ hiddenCategories: () => ({ live: [], movie: [], series: [], [kind]: ids }) }))

async function open(draft: AccountDraft) {
  const store = useCatalogStore()
  const account = (environment.storage as LocalStorage).storage.saveAccount(draft, { remember: true })
  await store.open(account, { onUpdated: (error) => updates.push(error?.code ?? null) })
  await store.refreshStale()
  // What the screens see.
  return store as CatalogStore & Pick<typeof store, 'refreshStale' | 'close'>
}
/** Replaces the answers to some actions of the provider. An error is thrown. */
function answering(answers: Record<string, unknown>) {
  environment.platform = {
    ...app.platform,
    fetchBytes: (url: string, options: Parameters<typeof app.platform.fetchBytes>[1]) => {
      const action = new URL(url).searchParams.get('action') ?? 'account'
      if (!(action in answers)) return app.platform.fetchBytes(url, options)
      const answer = answers[action]
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(new TextEncoder().encode(JSON.stringify(answer)).buffer)
    },
  }
}
const failure = (work: Promise<unknown>) => work.then(() => null, (error: { code: string }) => error.code)

beforeAll(async () => { app = await startTestPlatform({ slowMs: 300 }) })
afterAll(() => app.close())
beforeEach(() => {
  browser = new FakeBrowser()
  vi.stubGlobal('Worker', fakeWorkerClass(browser.catalogs))
  environment.platform = app.platform
  environment.storage = browser.open()
  updates.length = 0
  setActivePinia(createPinia())
  configureCatalog(sourcesWith())
})
afterEach(() => {
  useCatalogStore().close()
  vi.useRealTimers()
})

describe('updates', () => {
  it('never downloads more than two lists at a time', async () => {
    let running = 0
    let most = 0
    environment.platform = {
      ...app.platform,
      async fetchBytes(...parameters: Parameters<typeof app.platform.fetchBytes>) {
        most = Math.max(most, ++running)
        try {
          return await app.platform.fetchBytes(...parameters)
        } finally {
          running--
        }
      },
    }
    const catalog = await open(app.xtream('demo-two'))
    expect(catalog.sections.series.data?.items).toHaveLength(1_800)
    expect(most).toBe(2)
    expect(isReactive(catalog.sections.movie.data!.items)).toBe(false)
  })

  it('shows each section as soon as it arrives', async () => {
    const store = useCatalogStore()
    const done = open(app.xtream('slow.get_series-soon'))
    await vi.waitFor(() => expect(store.sections.live.status).toBe('ready'))
    expect(store.sections.series.status).toBe('loading')
    await done
    expect(store.sections.series.status).toBe('ready')
  })

  it('loses nothing when a section fails, and says which one', async () => {
    const catalog = await open(app.xtream('demo-lost'))
    const before = catalog.sections.movie.data
    app.provider.setFailure('demo-lost', 'html')
    await catalog.refresh()
    expect(catalog.sections.movie).toMatchObject({ status: 'ready', refreshing: false, error: { code: 'not_iptv' } })
    expect(catalog.sections.movie.data).toBe(before)

    const partial = await open(app.xtream('error500.get_vod_streams-lost'))
    expect(partial.sections.movie).toMatchObject({ status: 'error', data: null, error: { code: 'http', status: 500 } })
    expect(partial.sections.series.status).toBe('ready')
    expect(updates).toEqual([null, 'not_iptv', null])
  })

  it('downloads a playlist again, and never twice at once', async () => {
    const catalog = await open(app.playlist('demo-again'))
    const before = catalog.sections.live.data!
    await catalog.refreshStale()
    expect(app.actions('demo-again')).toHaveLength(1)
    const work = Promise.all([catalog.refresh(), catalog.refresh()])
    expect(catalog.sections.live.refreshing).toBe(true)
    // The previous Worker still answers.
    expect((await catalog.search({ text: 'horizon', limitPerKind: 1 })).counts.live).toBeGreaterThan(0)
    await work
    expect(app.actions('demo-again')).toHaveLength(2)
    expect(catalog.sections.live.data).not.toBe(before)
    expect(catalog.sections.live.data!.fetchedAt).toBeGreaterThan(before.fetchedAt)

    app.provider.setFailure('demo-again', 'offline')
    await catalog.refresh()
    expect(catalog.sections.live).toMatchObject({ status: 'ready', error: { code: 'unreachable' } })
    expect(catalog.sections.live.data!.items.length).toBeGreaterThan(3_000)
  })

  it('updates by itself after twelve hours', async () => {
    const catalog = await open(app.playlist('demo-old'))
    const realNow = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 11.9 * 3_600_000)
    await catalog.refreshStale()
    expect(app.actions('demo-old')).toHaveLength(1)
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 12.1 * 3_600_000)
    await catalog.refreshStale()
    vi.restoreAllMocks()
    expect(app.actions('demo-old')).toHaveLength(2)
  })

  it('updates a catalog dated in the future, left by a clock that was wrong', async () => {
    const catalog = await open(app.playlist('demo-clock'))
    vi.spyOn(Date, 'now').mockImplementation(() => 1_700_000_000_000)
    await catalog.refreshStale()
    vi.restoreAllMocks()
    expect(app.actions('demo-clock')).toHaveLength(2)
  })

  it('keeps the films when an empty list replaces them, unless asked twice', async () => {
    const catalog = await open(app.xtream('demo-emptied'))
    const before = catalog.sections.movie.data
    await vi.waitFor(() => expect(browser.catalogs.values.size).toBe(3))
    answering({ get_vod_streams: [] })
    const isIntact = async () => {
      expect(catalog.sections.movie).toMatchObject({ status: 'ready', refreshing: false, error: { code: 'http' } })
      expect(catalog.sections.movie.data).toBe(before)
      expect((await catalog.search({ text: 'phare', kind: 'movie', limitPerKind: 1 })).counts.movie).toBeGreaterThan(0)
      expect([...browser.catalogs.values].find(([key]) => key.endsWith('/movie'))![1]).toMatchObject({ fetchedAt: before!.fetchedAt })
    }
    const realNow = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 13 * 3_600_000)
    await catalog.refreshStale()
    await catalog.refreshStale()
    vi.restoreAllMocks()
    await isIntact()
    await catalog.refresh()
    await isIntact()
    expect(catalog.sections.live.error).toBeNull()

    // A full list in between starts the count again.
    environment.platform = app.platform
    await catalog.refresh()
    expect(catalog.sections.movie.error).toBeNull()
    answering({ get_vod_streams: [] })
    await catalog.refresh()
    expect(catalog.sections.movie.data!.items).not.toHaveLength(0)
    await catalog.refresh()
    expect(catalog.sections.movie).toMatchObject({ status: 'ready', error: null, data: { items: [] } })
  })

  it('keeps the films when their folders do not come', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    answering({ get_vod_categories: new AppError('timeout'), get_series_categories: 'pas une liste' })
    const catalog = await open(app.xtream('demo-folders'))
    expect(catalog.sections.movie).toMatchObject({ status: 'ready', error: { detail: 'no folders' }, data: { categories: [] } })
    expect(catalog.sections.series).toMatchObject({ status: 'ready', error: { detail: 'no folders' }, data: { categories: [] } })
    expect(catalog.sections.movie.data!.items).toHaveLength(6_500)
    await vi.waitFor(() => expect(browser.catalogs.values.size).toBe(3))

    environment.platform = app.platform
    vi.advanceTimersByTime(3_600_000)
    expect(catalog.sections.movie.refreshing, 'not every half hour').toBe(false)
    await catalog.refreshStale()
    expect(app.actions('demo-folders').filter((action) => action === 'get_live_streams'), 'only what is missing').toHaveLength(1)
    const { categories } = catalog.sections.movie.data!
    expect(categories.length).toBeGreaterThan(0)
    expect(catalog.sections.movie.error).toBeNull()
    answering({ get_vod_categories: new AppError('timeout') })
    await catalog.refresh()
    expect(catalog.sections.movie.error).toBeNull()
    expect(catalog.sections.movie.data!.categories, 'the known folders are better than none').toEqual(categories)
  })

  it('loads by itself what ZkPlayer could not load while it was stopped', async () => {
    answering({ get_vod_streams: new AppError('server_stopped'), get_series: new AppError('http', '', 500) })
    const catalog = await open(app.xtream('demo-stopped'))
    expect(catalog.sections.movie).toMatchObject({ status: 'error', error: { code: 'server_stopped' } })
    environment.platform = app.platform
    reportServer(false)
    reportServer(true)
    await vi.waitFor(() => expect(catalog.sections.movie).toMatchObject({ status: 'ready', error: null }), { timeout: 5_000 })
    expect(app.actions('demo-stopped').filter((action) => action === 'get_live_streams')).toHaveLength(1)
    expect(catalog.sections.series.error?.code).toBe('http')
  })

  it('reports a catalog that could not be kept', async () => {
    const problems: string[] = []
    ;(environment.storage as LocalStorage).onStorageProblem(({ target, reason }) => problems.push(`${target} ${reason}`))
    browser.catalogs.failure = new DOMException('full', 'QuotaExceededError')
    const catalog = await open(app.playlist('demo-full'))
    expect(catalog.sections.movie.status).toBe('ready')
    await vi.waitFor(() => expect(problems).toEqual(['catalog full']))
  })
})

describe('details', () => {
  it('keeps apart a film and a series that share an id', async () => {
    const catalog = await open(app.xtream('demo-shared'))
    const film = await catalog.movieDetail('100001')
    const series = await catalog.seriesDetail('100001')
    expect(film).toMatchObject({ durationSec: 6_300, ext: 'mkv' })
    expect(series.seasons.map(({ episodes }) => episodes.length)).toEqual([8, 8])
    expect(await catalog.movieDetail('100001')).toBe(film)
    expect(await catalog.seriesDetail('100001')).toBe(series)
    const details = () => app.actions('demo-shared').filter((action) => action.endsWith('_info'))
    expect(details()).toEqual(['get_vod_info', 'get_series_info'])

    await catalog.movieDetail('100003')
    await catalog.movieDetail('100003')
    expect(details()).toHaveLength(4)
  })

  it('are read again after an update of their section', async () => {
    const catalog = await open(app.xtream('demo-reread'))
    const film = await catalog.movieDetail('100001')
    const series = await catalog.seriesDetail('100001')
    answering({ get_vod_streams: new AppError('timeout') })
    await catalog.refresh()
    expect(await catalog.seriesDetail('100001')).not.toBe(series)
    expect(await catalog.movieDetail('100001')).toBe(film)
  })

  it('can be cancelled by the page or by the end of the session', async () => {
    const catalog = await open(app.xtream('slow.get_vod_info-c'))
    const page = new AbortController()
    const left = failure(catalog.movieDetail('100001', page.signal))
    page.abort()
    expect(await left).toBe('cancelled')
    const closed = failure(catalog.movieDetail('100001'))
    catalog.close()
    expect(await closed).toBe('cancelled')
  })

  it('come from the catalog for a playlist', async () => {
    const catalog = await open(app.playlist('demo-details'))
    const series = catalog.sections.series.data!.items.find(({ title }) => title === 'La Série sans fin')!
    const detail = await catalog.seriesDetail(series.id)
    expect(detail.seasons).toHaveLength(20)
    expect(detail.seasons[1].episodes[0]).toMatchObject({ season: 2, number: 1, url: expect.stringContaining('token=t1') })
    expect(await catalog.movieDetail(catalog.sections.movie.data!.items[1].id)).toMatchObject({ ext: 'mkv', year: 1980 })
    expect(await failure(catalog.movieDetail('gone'))).toBe('not_in_playlist')
  })
})

describe('lists', () => {
  const item = (id: string, title: string, categoryId: string, more: Partial<CatalogItem> = {}): CatalogItem => ({ id, kind: 'movie', title, categoryId, ...more })
  const items = [
    item('1', 'Drive', 'a', { rating: 7.8, addedAt: 30 }),
    item('2', 'Alien', 'a', { otherCategoryIds: ['b'], rating: 8.5, addedAt: 10 }),
    item('3', 'Crash', 'b', { addedAt: 40 }),
    item('4', 'Brazil', 'b', { rating: 7.8 }),
    item('5', 'Eden', ''),
  ]
  const show = () => {
    const catalog = useCatalogStore()
    const categories = [{ id: 'a', name: 'Action' }, { id: 'b', name: 'Drame' }]
    catalog.sections.movie.data = buildSection({ kind: 'movie', items, categories, fetchedAt: 1 })
    return catalog
  }
  const titles = (list: readonly CatalogItem[]) => list.map(({ title }) => title[0]).join('')

  it('sorts, with names for the ties and unknown values last', () => {
    const catalog = show()
    expect((['name_asc', 'name_desc', 'rating', 'recent'] as const).map((sort) => titles(catalog.list('movie', null, sort))))
      .toEqual(['ABCDE', 'EDCBA', 'ABDCE', 'CDABE'])
    expect(titles(catalog.list('movie', 'b', 'name_asc'))).toBe('ABC')
    expect(catalog.list('movie', 'b', 'name_asc')).toBe(catalog.list('movie', 'b', 'name_asc'))
    expect(catalog.itemById('movie', '4')?.title).toBe('Brazil')
  })

  it('takes the end of the file for the latest additions when nothing is dated', () => {
    const catalog = useCatalogStore()
    const undated = ['Drive', 'Alien', 'Crash'].map((title, index) => item(String(index), title, 'a'))
    catalog.sections.movie.data = buildSection({ kind: 'movie', items: undated, categories: [], fetchedAt: 1 })
    expect(titles(catalog.list('movie', null, 'recent'))).toBe('CAD')
  })

  it('tells whether anything is rated', () => {
    const catalog = show()
    expect([catalog.hasRatings('movie'), catalog.hasRatings('series')]).toEqual([true, false])
    catalog.sections.movie.data = buildSection({ kind: 'movie', items: [item('1', 'Drive', 'a')], categories: [], fetchedAt: 1 })
    expect(catalog.hasRatings('movie')).toBe(false)
  })

  it('hides a content when all of its folders are hidden', () => {
    const catalog = show()
    expect(titles(catalog.list('movie', null, 'name_asc'))).toBe('ABCDE')
    hiding('movie', ['a'])
    expect(titles(catalog.list('movie', null, 'name_asc'))).toBe('ABCE')
    expect(catalog.visibleCategories('movie').map(({ id }) => id)).toEqual(['b'])
    expect(titles(catalog.list('movie', 'a', 'name_asc'))).toBe('AD')
    hiding('movie', ['a', 'b'])
    expect(titles(catalog.list('movie', null, 'name_asc'))).toBe('E')
    hiding('series', ['a'])
    expect(titles(catalog.list('movie', null, 'name_asc'))).toBe('ABCDE')
  })

  it('searches with the hidden folders and the favorites', async () => {
    const catalog = await open(app.xtream('demo-search'))
    const query = { text: 'phare', kind: 'movie' as const, limitPerKind: 3 }
    const all = await catalog.search(query)
    const last = catalog.list('movie', null, 'name_desc').find(({ title }) => title.startsWith('Phare'))!
    configureCatalog(sourcesWith({
      hiddenCategories: () => ({ live: [], movie: ['1'], series: [] }),
      favoriteKeys: () => new Set([`movie:${last.id}`]),
    }))
    const some = await catalog.search(query)
    expect(some.items.movie[0].id).toBe(last.id)
    expect(some.counts.movie).toBeLessThan(all.counts.movie)
    catalog.close()
    expect(await failure(catalog.search(query))).toBe('cancelled')
  })
})

describe('TV guide', () => {
  const guide = (username: string) => app.actions(username).filter((action) => action === 'get_short_epg').length

  it('gives the current and the next program', async () => {
    await open(app.xtream('demo-guide'))
    const epg = useEpgStore()
    expect(epg.nowNext('1')).toBe('loading')
    expect(epg.nowNext('1')).toBe('loading')
    await vi.waitFor(() => expect(epg.nowNext('1')).toMatchObject({ now: { title: 'Le journal de l’été' }, next: { title: 'Météo' } }))
    // Channel 10 has no guide.
    expect(epg.nowNext('10')).toEqual({ now: null, next: null })
    expect(guide('demo-guide')).toBe(1)

    const realNow = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 5.5 * 60_000)
    expect(epg.nowNext('1')).not.toBe('loading')
    await vi.waitFor(() => expect(guide('demo-guide')).toBe(2))
    vi.restoreAllMocks()
  })

  it('asks nothing when the guide is off, or for a playlist', async () => {
    configureCatalog(sourcesWith({ showEpg: () => false }))
    await open(app.xtream('demo-off'))
    const epg = useEpgStore()
    expect(epg.nowNext('1')).toBe('unavailable')
    configureCatalog(sourcesWith())
    await open(app.playlist('demo-off'))
    expect(epg.nowNext('1')).toBe('unavailable')
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(guide('demo-off')).toBe(0)
  })

  it('gives up after three failures in a row, until another account opens', async () => {
    await open(app.xtream('error500.get_short_epg-x'))
    const epg = useEpgStore()
    for (const id of ['1', '2', '3', '4', '5', '6', '7', '8']) epg.nowNext(id)
    await vi.waitFor(() => expect(epg.nowNext('9')).toBe('unavailable'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(guide('error500.get_short_epg-x')).toBeLessThanOrEqual(4)
    await open(app.xtream('demo-after'))
    expect(epg.nowNext('1')).toBe('loading')
  })

  it('tries again after an update, or when ZkPlayer is started again', async () => {
    const catalog = await open(app.xtream('demo-revive'))
    const epg = useEpgStore()
    const giveUp = async () => {
      answering({ get_short_epg: new AppError('server_stopped') })
      for (const id of ['1', '2', '3', '4', '5']) epg.nowNext(id)
      await vi.waitFor(() => expect(epg.nowNext('9')).toBe('unavailable'))
      environment.platform = app.platform
    }
    const isBack = () => vi.waitFor(() => expect(epg.nowNext('1')).toMatchObject({ now: { title: 'Le journal de l’été' } }))
    await giveUp()
    await catalog.refresh()
    await isBack()

    await open(app.xtream('demo-revive2'))
    await giveUp()
    reportServer(false)
    reportServer(true)
    await isBack()
  })

  it('forgets programs dated in the future, left by a clock that was wrong', async () => {
    await open(app.xtream('demo-clock2'))
    const epg = useEpgStore()
    const realNow = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 3_600_000)
    epg.nowNext('1')
    await vi.waitFor(() => expect(epg.nowNext('1')).not.toBe('loading'))
    vi.restoreAllMocks()
    epg.nowNext('1')
    await vi.waitFor(() => expect(guide('demo-clock2')).toBe(2))
  })
})
