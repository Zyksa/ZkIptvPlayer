// @vitest-environment happy-dom
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { FakeVlc } from '../../server/testing/fake-vlc'
import { createVlcController } from '../../server/vlc/controller.mjs'
import { createSimulatedVlc } from '../../tests/fixtures/simulated-vlc.mjs'
import type { SavedMedia, VlcRemote } from '@/contracts'
import { createSources, episode, openPage, signIn, type Page } from '@/stores/test-support'

const platform = vi.hoisted(() => ({ vlc: null as VlcRemote | null }))
vi.mock('@/platform', () => ({ getPlatform: () => platform }))
vi.mock('@/provider', () => ({ resolveStreamUrl: (_: unknown, { id }: SavedMedia) => `http://provider.example/${id}` }))

let page: Page
let app: VueWrapper
let visibility: DocumentVisibilityState = 'visible'

function setVisibility(value: DocumentVisibilityState) {
  visibility = value
  document.dispatchEvent(new Event('visibilitychange'))
}
async function open() {
  page = await openPage()
  page.configurePlayback(createSources())
  signIn(page)
  app = mount(defineComponent({ setup: () => { page.useVlcSync() }, template: '<div />' }))
  await vi.advanceTimersByTimeAsync(0)
}
function close() {
  app.unmount()
  page.closeAccountData()
}

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_790_000_000_000 })
  localStorage.clear()
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
})
afterEach(() => {
  close()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function expectThirdEpisode() {
  const history = page.useHistoryStore()
  expect(history.mark('episode:7:1')?.finished).toBe(true)
  expect(history.mark('episode:7:2')?.finished).toBe(true)
  expect(history.mark('episode:7:3')?.finished).toBe(false)
  expect(history.resumePosition('episode:7:3')).toBe(720)
  expect(history.resumable).toHaveLength(1)
  expect(history.resumable[0]).toMatchObject({ key: 'series:7', position: 720, media: { title: 'Chapitre 3', season: 1, episode: 3 } })
}

it('finds two episodes seen and the third at its position when a sleeping tab comes back', async () => {
  const vlc = createSimulatedVlc({ durationSec: 2_700 })
  platform.vlc = vlc
  await open()
  await page.usePlaybackStore().play(episode(1))
  setVisibility('hidden')
  // The browser froze the tab: VLC moved on, no timer ran.
  vlc.advance(1 + 2 * 2_700 + 720)
  setVisibility('visible')
  await vi.advanceTimersByTimeAsync(0)
  expectThirdEpisode()
})

it('finds the same thing when the page was closed all evening', async () => {
  const vlc = createSimulatedVlc({ durationSec: 2_700 })
  platform.vlc = vlc
  await open()
  await page.usePlaybackStore().play(episode(1))
  close()
  vlc.advance(1 + 2 * 2_700 + 720)
  vlc.closeWindow()
  await open()
  expectThirdEpisode()
})

it('agrees with the controller of the local server, down to a video resumed in the VLC window', async () => {
  const root = mkdtempSync(join(tmpdir(), 'zk-sync-'))
  const vlc = new FakeVlc({ duration: 2_700 })
  const controller = createVlcController({
    spawn: vlc.spawn, fetch: vlc.fetch, tempRoot: root, locate: async () => ({ path: join(root, 'vlc.exe'), version: null }),
  })
  platform.vlc = controller as unknown as VlcRemote
  try {
    await open()
    const playback = page.usePlaybackStore()
    await playback.play(episode(10))
    close()
    await vi.advanceTimersByTimeAsync(2 * 2_703_000 + 600_000)
    await open()
    const history = page.useHistoryStore()
    expect([10, 11].map((number) => history.mark(`episode:7:${number}`)?.finished)).toEqual([true, true])
    expect(history.lastEpisode('7')).toMatchObject({ season: 2, episode: 2 })
    expect(Math.abs(history.resumePosition('episode:7:12') - 600)).toBeLessThan(10)

    await vi.advanceTimersByTimeAsync(2_150_000)
    expect(page.usePlaybackStore().current).toBeNull()
    expect(history.resumable).toEqual([])
    await controller.command({ type: 'stop' })
    // The user presses "play" in VLC: the same session starts again.
    vlc.last.handle('/requests/status.json?command=pl_pause', `Basic ${Buffer.from(`:${vlc.last.password}`).toString('base64')}`)
    await vi.advanceTimersByTimeAsync(300_000)
    expect(page.usePlaybackStore().current).toMatchObject({ phase: 'playing', media: { key: 'episode:7:12' } })
    expect(history.resumable[0].media.key).toBe('episode:7:12')
  } finally {
    controller.dispose()
    rmSync(root, { recursive: true, force: true })
  }
})

it('reads every 3 seconds on screen, 15 when hidden, and at pagehide', async () => {
  const vlc = createSimulatedVlc()
  const status = vi.fn(vlc.status)
  platform.vlc = { ...vlc, status }
  await open()
  expect(status).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(9_000)
  expect(status).toHaveBeenCalledTimes(4)
  setVisibility('hidden')
  await vi.advanceTimersByTimeAsync(14_000)
  expect(status).toHaveBeenCalledTimes(4)
  await vi.advanceTimersByTimeAsync(1_000)
  expect(status).toHaveBeenCalledTimes(5)
  window.dispatchEvent(new Event('pagehide'))
  await vi.advanceTimersByTimeAsync(0)
  expect(status).toHaveBeenCalledTimes(6)
  app.unmount()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(status).toHaveBeenCalledTimes(6)
})
