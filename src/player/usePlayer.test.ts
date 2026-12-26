// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef, type EffectScope } from 'vue'
import type { Account, CatalogEpisode, SavedMedia } from '@/contracts'
import type { Page } from '@/stores/test-support'
import { FakeBridge, FakeVideo } from './test-support'

const { platform } = vi.hoisted(() => ({ platform: { value: {} as Record<string, unknown> } }))
vi.mock('@/platform', () => ({ getPlatform: () => platform.value, getUpdater: () => null }))

let page: Page
let scope: EffectScope
let video: FakeVideo
let bridge: FakeBridge
let account: Account
const desktopWindow = { isFullscreen: vi.fn(), setFullscreen: vi.fn(), onResized: vi.fn(), onCloseRequested: vi.fn() }
const openInVlc = vi.fn()
const film: SavedMedia = { key: 'movie:7', kind: 'movie', id: '7', title: 'Marée basse', ext: 'mkv' }

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  sessionStorage.clear()
  bridge = new FakeBridge()
  let isFull = false
  desktopWindow.isFullscreen.mockReset().mockImplementation(async () => isFull)
  desktopWindow.setFullscreen.mockReset().mockImplementation(async (value: boolean) => { isFull = value })
  desktopWindow.onResized.mockReset().mockResolvedValue(() => {})
  desktopWindow.onCloseRequested.mockReset().mockResolvedValue(() => {})
  openInVlc.mockReset().mockResolvedValue(undefined)
  platform.value = {
    mode: 'desktop', vlc: null, desktop: Object.assign(bridge, { openInVlc, window: desktopWindow }),
    fetchBytes: async () => { throw new Error('offline') },
  }
  const support = await import('@/stores/test-support')
  page = await support.openPage()
  account = support.signIn(page)
  page.configurePlayback(support.createSources())
})
afterEach(() => {
  scope?.stop()
  vi.useRealTimers()
})

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

async function mountPlayer() {
  const { usePlayer } = await import('./usePlayer')
  video = new FakeVideo()
  scope = effectScope()
  const player = scope.run(() => usePlayer(shallowRef(video.element)))!
  await nextTick()
  return player
}

async function playFilm(position: number) {
  bridge.answers.remux = { phase: 'streaming', durationSec: 7_200, startOffsetSec: 0 }
  await page.usePlaybackStore().play(film)
  await settle(1_100)
  video.show()
  video.playUntil(position)
}

it('plays the current content, resumes it, and saves it before the next one', async () => {
  const player = await mountPlayer()
  const playback = page.usePlaybackStore()
  const history = page.useHistoryStore()
  await playFilm(1_000)
  expect(bridge.opened[0]).toMatchObject({ url: 'http://provider.example/movie/demo/zk-secret/7.mkv', kind: 'vod', startAt: 0, bufferMb: 64 })
  expect(history.entries.map(({ key }) => key)).toEqual(['movie:7'])

  await playback.play({ key: 'live:3', kind: 'live', id: '3', title: 'Canal 3' })
  expect(history.resumePosition('movie:7')).toBe(1_000)
  await settle(1_500)
  expect(bridge.opened.at(-1)).toMatchObject({ kind: 'live', startAt: 0 })
  // Never shown: not in the history.
  expect(history.entries.map(({ key }) => key)).toEqual(['movie:7'])

  player.close()
  await settle(3_000)
  expect(player.state.phase).toBe('idle')
  await playback.play(film)
  await settle(1_500)
  expect(bridge.opened.at(-1)).toMatchObject({ startAt: 1_000 })
  expect(player.state.position).toBe(1_000)
})

it('remembers the volume, the speed and the boost', async () => {
  const player = await mountPlayer()
  player.setVolume(0.4)
  player.toggleMute()
  player.setSpeed(1.25)
  player.boost.toggle()
  expect(page.storage.loadPreferences()).toMatchObject({ volume: 0.4, muted: true, speed: 1.25, audioBoost: true })
  expect(player.boost.isOn.value).toBe(true)
  scope.stop()
  const again = await mountPlayer()
  expect(again.state).toMatchObject({ volume: 0.4, muted: true, speed: 1.25 })
})

it('frees the connection before VLC opens, then closes', async () => {
  const player = await mountPlayer()
  await playFilm(600)
  openInVlc.mockImplementationOnce(async () => { expect(bridge.current).toBeNull() })
  const handover = player.openInVlc()
  expect(player.isOpeningVlc.value).toBe(true)
  await settle(1_100)
  expect(await handover).toBeNull()
  expect(openInVlc).toHaveBeenCalledWith('http://provider.example/movie/demo/zk-secret/7.mkv', 600)
  expect(page.usePlaybackStore().current).toBeNull()
  expect(page.useHistoryStore().resumePosition('movie:7')).toBe(600)
})

it('plays on when VLC does not open', async () => {
  const player = await mountPlayer()
  await playFilm(600)
  openInVlc.mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'vlc_not_found' }))
  const handover = player.openInVlc()
  await settle(1_100)
  expect(await handover).not.toBeNull()
  await settle()
  expect(bridge.opened.at(-1)).toMatchObject({ startAt: 600 })
  expect(player.state.paused).toBe(false)
})

it('leaves the fullscreen it entered', async () => {
  const player = await mountPlayer()
  await player.fullscreen.toggle()
  expect(player.fullscreen.isFullscreen.value).toBe(true)
  scope.stop()
  expect(desktopWindow.setFullscreen).toHaveBeenLastCalledWith(false)
})

it('finds the address of an episode in a playlist account', async () => {
  const { resolveStream } = await import('./resolve-stream')
  const data = await import('@/stores/account-data')
  const m3u = page.storage.saveAccount({ kind: 'm3u', url: 'http://a.test/l.m3u' }, { remember: true })
  data.openAccountData(m3u)
  const found: CatalogEpisode = { id: 'e2', season: 1, number: 2, title: 'Deux', url: 'http://a.test/e2.mkv', durationSec: 1_300 }
  const catalog = {
    itemById: () => undefined, movieDetail: vi.fn(),
    seriesDetail: async () => ({ seasons: [{ number: 1, episodes: [found] }] }),
  }
  const media: SavedMedia = { key: 'episode:s:e2', kind: 'episode', id: 'e2', title: 'Deux', seriesId: 's' }
  expect(await resolveStream(catalog, media)).toEqual({ url: 'http://a.test/e2.mkv', duration: 1_300 })
  await expect(resolveStream(catalog, { ...media, id: 'gone' })).rejects.toMatchObject({ code: 'not_in_playlist' })
  expect(account.id).not.toBe(m3u.id)
})
