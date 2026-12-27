import { createPinia, setActivePinia } from 'pinia'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, type EffectScope } from 'vue'
import type { AccountDraft, SavedMedia } from '@/contracts'
import { startTestPlatform, type TestPlatform } from '@/provider/test-support'
import { FakeBrowser } from '@/storage/test-support'
import { fakeWorkerClass } from '@/workers/test-support'

const environment = vi.hoisted(() => ({ platform: null as unknown, storage: null as unknown }))
vi.mock('@/platform', () => ({ getPlatform: () => environment.platform }))
vi.mock('@/storage', async (original) => ({ ...await original<object>(), getStorage: () => environment.storage }))

import { activeAccount } from '@/stores/account-data'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { usePlaybackStore } from '@/stores/playback'
import { useSessionStore } from '@/stores/session'
import { connectStores } from './connect-stores'

let app: TestPlatform
let browser: FakeBrowser
let scope: EffectScope
let stores: ReturnType<typeof readStores>

const readStores = () => ({
  session: useSessionStore(),
  catalog: useCatalogStore(),
  library: useLibraryStore(),
  history: useHistoryStore(),
  playback: usePlaybackStore(),
})

/** A new page in the same browser, before the session starts. */
function openPage() {
  scope?.stop()
  setActivePinia(createPinia())
  environment.storage = browser.open()
  scope = effectScope()
  scope.run(connectStores)
  stores = readStores()
}
async function signIn(draft: AccountDraft) {
  expect(await stores.session.signIn(draft, { remember: true })).toBe(true)
  await nextTick()
  return stores.session.account!.id
}
const film = (id: string): SavedMedia => ({ key: `movie:${id}`, kind: 'movie', id, title: `Film ${id}` })
const favorites = () => stores.library.favorites.map(({ id }) => id)
const settled = () => vi.waitFor(() => {
  for (const { status, refreshing } of Object.values(stores.catalog.sections)) {
    expect(status).toBe('ready')
    expect(refreshing).toBe(false)
  }
}, { timeout: 10_000 })

beforeAll(async () => { app = await startTestPlatform() })
afterAll(() => app.close())
beforeEach(() => {
  browser = new FakeBrowser()
  vi.stubGlobal('Worker', fakeWorkerClass(browser.catalogs))
  vi.stubGlobal('window', new EventTarget())
  environment.platform = app.platform
  openPage()
})
afterEach(async () => {
  stores.catalog.close()
  await nextTick()
  scope.stop()
})

describe('data of the open account', () => {
  it('never mixes the favourites of two accounts', async () => {
    const first = await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    stores.history.recordProgress(film('1'), 600, 5_400)

    const second = await signIn(app.xtream('demo-b'))
    expect(second).not.toBe(first)
    expect(favorites()).toEqual([])
    expect(stores.history.entries).toEqual([])
    stores.library.toggleFavorite(film('2'))
    expect(favorites()).toEqual(['2'])

    expect(await stores.session.switchTo(first)).toBe(true)
    await nextTick()
    expect(activeAccount.value?.id).toBe(first)
    expect(favorites()).toEqual(['1'])
    expect(stores.history.resumePosition('movie:1')).toBe(600)

    expect(await stores.session.switchTo(second)).toBe(true)
    await nextTick()
    expect(favorites()).toEqual(['2'])
    expect(stores.history.entries).toEqual([])
  })

  it('stays on screen while another account is being added, and after it failed', async () => {
    const first = await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    const attempt = stores.session.signIn(app.xtream('expired'), { remember: true })
    await nextTick()
    expect(favorites()).toEqual(['1'])
    expect(await attempt).toBe(false)
    await nextTick()
    expect(activeAccount.value?.id).toBe(first)
    expect(favorites()).toEqual(['1'])
  })

  it('is closed by a sign-out, and found again by the next sign-in', async () => {
    const id = await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    await stores.session.signOut({ eraseData: false })
    await nextTick()
    expect(activeAccount.value).toBeNull()
    expect(favorites()).toEqual([])
    // Nothing is written any more, not even under the previous account.
    stores.library.toggleFavorite(film('9'))

    expect(await signIn(app.xtream('demo-a'))).toBe(id)
    expect(favorites()).toEqual(['1'])
  })

  it('is gone after a sign-out that erases it', async () => {
    await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    await stores.session.signOut({ eraseData: true })
    await nextTick()
    expect(favorites()).toEqual([])
    await signIn(app.xtream('demo-a'))
    expect(favorites()).toEqual([])
  })

  it('follows a connection whose password or address was edited', async () => {
    const id = await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    const moved = { ...app.xtream('demo-a'), server: app.provider.url.replace('127.0.0.1', 'localhost') }
    expect(await stores.session.editConnection(moved)).toBe(true)
    await nextTick()
    expect(activeAccount.value).toMatchObject({ id, server: moved.server })
    expect(favorites()).toEqual(['1'])
    stores.library.toggleFavorite(film('2'))
    expect(favorites()).toHaveLength(2)
  })

  it('is there from the start when a session is restored', async () => {
    const id = await signIn(app.xtream('demo-a'))
    stores.library.toggleFavorite(film('1'))
    stores.catalog.close()
    await nextTick()
    openPage()
    expect(favorites()).toEqual([])
    await stores.session.start()
    await nextTick()
    expect(activeAccount.value?.id).toBe(id)
    expect(favorites()).toEqual(['1'])
  })
})

describe('catalog, library and playback', () => {
  it('hides the folders hidden by the open account only', async () => {
    const first = await signIn(app.xtream('demo-a'))
    await settled()
    const [folder] = stores.catalog.visibleCategories('movie')
    stores.library.setCategoryHidden('movie', folder.id, true)
    expect(stores.catalog.visibleCategories('movie').map(({ id }) => id)).not.toContain(folder.id)

    await signIn(app.xtream('demo-b'))
    await settled()
    expect(stores.catalog.visibleCategories('movie').map(({ id }) => id)).toContain(folder.id)

    await stores.session.switchTo(first)
    await settled()
    expect(stores.catalog.visibleCategories('movie').map(({ id }) => id)).not.toContain(folder.id)
  })

  it('completes the episodes of an older version once the series are known', async () => {
    await signIn(app.xtream('demo-a'))
    await settled()
    const series = stores.catalog.sections.series.data!.items[0]
    const [season] = (await stores.catalog.seriesDetail(series.id)).seasons
    const episode = season.episodes[0]
    stores.history.recordStart({ key: `episode:${episode.id}`, kind: 'episode', id: episode.id, title: 'Sans nom', seriesId: series.id })
    stores.catalog.close()
    await nextTick()

    openPage()
    await stores.session.start()
    await vi.waitFor(() => expect(stores.history.entries[0]?.media).toMatchObject({
      seriesTitle: series.title, season: season.number, episode: episode.number,
    }), { timeout: 10_000 })
  })

  it('gives back the pictures of what was imported before the end of the download', async () => {
    await signIn(app.xtream('demo-a'))
    expect(stores.catalog.sections.movie.data).toBeNull()
    stores.library.toggleFavorite(film('100001'))
    stores.library.toggleFavorite(film('unknown'))
    stores.library.createFolder('Soirée', film('100001'))
    stores.history.recordProgress(film('100001'), 600, 5_400)

    await settled()
    await nextTick()
    const { poster } = stores.catalog.itemById('movie', '100001')!
    expect(poster).toBeTruthy()
    expect(Object.fromEntries(stores.library.favorites.map((saved) => [saved.id, saved.poster]))).toEqual({ 100001: poster, unknown: undefined })
    expect(stores.library.folders[0].items[0].poster).toBe(poster)
    expect(stores.history.entries[0]).toMatchObject({ position: 600, media: { poster } })
  })

  it('gives the player the channels and the episodes of the catalog', async () => {
    await signIn(app.xtream('demo-a'))
    await settled()
    const series = stores.catalog.sections.series.data!.items[0]
    const [first, second] = (await stores.catalog.seriesDetail(series.id)).seasons.flatMap(({ episodes }) => episodes)
    await stores.playback.play({ key: `episode:${first.id}`, kind: 'episode', id: first.id, title: first.title, seriesId: series.id })
    expect(stores.playback.current?.next?.id).toBe(second.id)
    await stores.playback.stop()
  })
})
