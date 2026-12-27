// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSimulatedVlc } from '../../tests/fixtures/simulated-vlc.mjs'
import type { PlaybackStore, SavedMedia, VlcRemote } from '@/contracts'
import { createSources, episode, item, media, openPage, seriesDetail, signIn, type Page } from './test-support'

const platform = vi.hoisted(() => ({ vlc: null as VlcRemote | null }))
const resolveStreamUrl = vi.hoisted(() => vi.fn())
vi.mock('@/platform', () => ({ getPlatform: () => platform }))
vi.mock('@/provider', () => ({ resolveStreamUrl }))

const MINUTE = 60
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
let page: Page
let vlc: ReturnType<typeof createSimulatedVlc>
let sources: ReturnType<typeof createSources>

/** As if the page was opened, or reloaded: VLC goes on by itself. */
async function open(username = 'demo') {
  page = await openPage()
  const { AppError } = await import('@/contracts')
  makeError = (code) => new AppError(code)
  page.configurePlayback(sources)
  return signIn(page, username)
}
let makeError: (code: 'vlc_not_found' | 'vlc_failed') => Error

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_790_000_000_000 })
  localStorage.clear()
  sessionStorage.clear()
  resolveStreamUrl.mockReset().mockImplementation((_: unknown, { kind, id }: SavedMedia) => `http://provider.example/${kind}/u/p/${id}.mkv`)
  sources = createSources()
  vlc = createSimulatedVlc({ durationSec: 45 * MINUTE, createError: (code) => makeError(code) })
  platform.vlc = vlc
  await open()
})
afterEach(() => {
  page.closeAccountData()
  vi.useRealTimers()
})

describe('play', () => {
  it('sends one request for two quick clicks, then accepts another one', async () => {
    const playback: PlaybackStore = page.usePlaybackStore()
    const first = playback.play(media('movie', '1'))
    expect(playback.openingKey).toBe('movie:1')
    await Promise.all([first, playback.play(media('movie', '1'))])
    await playback.play(media('movie', '1'))
    expect(vlc.requests).toHaveLength(1)

    vlc.advance(5)
    await page.usePlaybackStore().syncVlc()
    expect(playback.openingKey).toBeNull()
    await vi.advanceTimersByTimeAsync(2_000)
    await playback.play(media('movie', '1'))
    expect(vlc.requests).toHaveLength(2)
  })

  it('starts again from the beginning at once, even right after a resume', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'))
    vlc.advance(5)
    await playback.syncVlc()
    expect(playback.openingKey).toBeNull()
    await playback.play(media('movie', '1'), { startAt: 0 })
    await playback.play(media('movie', '1'), { startAt: 0 })
    expect(vlc.requests).toHaveLength(2)
  })

  it('ignores a second click for 2 seconds, and for as long as VLC is opening', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'))
    await vi.advanceTimersByTimeAsync(1_500)
    await playback.syncVlc()
    expect(playback.current?.phase).toBe('playing')
    await playback.play(media('movie', '1'))
    expect(vlc.requests).toHaveLength(1)

    platform.vlc = vlc = createSimulatedVlc({ openingMs: 10_000 })
    await playback.play(media('movie', '2'))
    await vi.advanceTimersByTimeAsync(5_000)
    await playback.syncVlc()
    await playback.play(media('movie', '2'))
    expect(vlc.requests).toHaveLength(1)
  })

  it('skips the choices made while the local server is busy, except the last', async () => {
    platform.vlc = { ...vlc, play: async (request) => { await wait(500); return vlc.play(request) } }
    const playback = page.usePlaybackStore()
    const all = []
    for (const id of ['1', '2', '3']) {
      all.push(playback.play(media('movie', id)))
      await vi.advanceTimersByTimeAsync(100)
    }
    await vi.advanceTimersByTimeAsync(2_000)
    await Promise.all(all)
    expect(vlc.requests.map((request) => request.queue[0].key)).toEqual(['movie:1', 'movie:3'])
  })

  it('only sends the first and the last of several quick choices', async () => {
    const playback = page.usePlaybackStore()
    await Promise.all(['1', '2', '3', '4'].map((id) => playback.play(media('movie', id))))
    expect(vlc.requests.map((request) => request.queue[0].key)).not.toContain('movie:2')
    expect(vlc.requests.at(-1)?.queue[0].key).toBe('movie:4')
    expect(playback.current?.media.key).toBe('movie:4')
  })

  it('drops a series whose episodes arrive after another choice', async () => {
    let answer = (_: ReturnType<typeof seriesDetail>) => {}
    sources.seriesDetail.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    const playback = page.usePlaybackStore()
    const slow = playback.play(episode(1))
    await playback.play(media('movie', '1'))
    answer(seriesDetail(12))
    await slow
    expect(vlc.requests.map((request) => request.queue[0].key)).toEqual(['movie:1'])
    expect(playback.current?.media.key).toBe('movie:1')
  })

  it('queues the following episodes across seasons, with the settings', async () => {
    const { usePreferencesStore } = await import('./preferences')
    usePreferencesStore().update({ bufferLevel: 'long', hardwareDecoding: false })
    await page.usePlaybackStore().play(episode(9))
    const [request] = vlc.requests
    expect(request.queue.map((entry) => entry.key)).toEqual(['episode:7:9', 'episode:7:10', 'episode:7:11', 'episode:7:12'])
    expect(request.queue[2].title).toBe('Les Falaises - S2 É1 - Chapitre 11')
    expect(request).toMatchObject({ kind: 'vod', startAt: 0, options: { hardwareDecoding: false, networkCachingMs: 4_000 } })
    expect(page.usePlaybackStore().current?.next?.key).toBe('episode:7:10')
  })

  it('sends a single episode when chaining is off, and still knows the next one', async () => {
    const { usePreferencesStore } = await import('./preferences')
    usePreferencesStore().update({ autoPlayNext: false })
    const playback = page.usePlaybackStore()
    await playback.play(episode(1))
    expect(vlc.requests[0].queue).toHaveLength(1)

    await playback.syncVlc()
    vlc.advance(46 * MINUTE)
    await playback.syncVlc()
    expect(playback.current).toMatchObject({ phase: 'ended', next: { key: 'episode:7:2' } })
    expect(page.useHistoryStore().resumable[0]).toMatchObject({ media: { key: 'episode:7:2' }, position: 0 })
    await playback.playNext()
    expect(vlc.requests[1].queue[0].key).toBe('episode:7:2')
  })

  it('stays within every limit with 1,000 episodes and long addresses', async () => {
    sources.seriesDetail.mockResolvedValue(seriesDetail(1_000, 1_000))
    const playback = page.usePlaybackStore()
    await playback.play(episode(1, 1_000))
    expect(vlc.requests[0].queue).toHaveLength(200)
    expect(localStorage.getItem('zkplayer.queues')!.length).toBeLessThan(100_000)

    // The last of the queue still knows what follows.
    vlc.advance(200 * 45 * MINUTE + 5)
    await playback.syncVlc()
    const history = page.useHistoryStore()
    expect(history.lastEpisode('7')?.key).toBe('episode:7:201')
    expect(history.mark('episode:7:200')?.finished).toBe(true)

    resolveStreamUrl.mockImplementation((_: unknown, { id }: SavedMedia) => `http://provider.example/${'x'.repeat(4_000)}/${id}`)
    await playback.play(episode(300, 1_000))
    const request = vlc.requests[1]
    expect(request.queue.length).toBeGreaterThan(50)
    expect(new TextEncoder().encode(JSON.stringify(request)).length).toBeLessThan(512 * 1024)
  })

  it('plays the chosen episode when the list fails, or takes too long', async () => {
    const playback = page.usePlaybackStore()
    sources.seriesDetail.mockRejectedValueOnce(new Error('offline'))
    await playback.play(episode(1))
    expect(vlc.requests[0].queue.map((entry) => entry.key)).toEqual(['episode:7:1'])

    let answer = (_: ReturnType<typeof seriesDetail>) => {}
    sources.seriesDetail.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    const slow = playback.play(episode(2))
    await vi.advanceTimersByTimeAsync(6_000)
    await slow
    expect(vlc.requests[1].queue).toHaveLength(1)
    answer(seriesDetail(12))
    await vi.advanceTimersByTimeAsync(0)
    vlc.advance(46 * MINUTE)
    await playback.syncVlc()
    expect(page.useHistoryStore().lastEpisode('7')?.key).toBe('episode:7:3')
  })

  it('knows the next episode of the player window even when the list comes late', async () => {
    platform.vlc = null
    const playback = page.usePlaybackStore()
    let answer = (_: ReturnType<typeof seriesDetail>) => {}
    sources.seriesDetail.mockReturnValueOnce(new Promise((resolve) => { answer = resolve }))
    const slow = playback.play(episode(2))
    await vi.advanceTimersByTimeAsync(6_000)
    await slow
    const { current } = playback
    expect(current?.next).toBeNull()
    answer(seriesDetail(12))
    await vi.advanceTimersByTimeAsync(0)
    expect(playback.current?.next?.key).toBe('episode:7:3')
    // The same object: another one would start the video again.
    expect(playback.current).toBe(current)
  })

  it('queues one version of each episode', async () => {
    const detail = seriesDetail(3)
    detail.seasons[0].episodes = detail.seasons[0].episodes.flatMap((entry) =>
      ['VF', 'VOSTFR'].map((version) => ({ ...entry, id: `${entry.id}${version}`, title: `${entry.title} ${version}` })))
    sources.seriesDetail.mockResolvedValue(detail)
    await page.usePlaybackStore().play({ ...episode(1), key: 'episode:7:1VOSTFR', id: '1VOSTFR', title: 'Chapitre 1 VOSTFR' })
    expect(vlc.requests[0].queue.map((entry) => entry.key)).toEqual(['episode:7:1VOSTFR', 'episode:7:2VOSTFR', 'episode:7:3VOSTFR'])
    expect(page.usePlaybackStore().current?.next?.key).toBe('episode:7:2VOSTFR')
  })

  it.each([true, false])('resumes at its position an episode put back online with another id (VLC: %s)', async (hasVlc) => {
    if (!hasVlc) platform.vlc = null
    const old: SavedMedia = { ...episode(2), key: 'episode:7:old', id: 'old' }
    const history = page.useHistoryStore()
    history.recordStart(old)
    history.recordProgress(old, 600, 2_700)
    const playback = page.usePlaybackStore()
    await playback.play(old)
    expect(playback.current).toMatchObject({ media: { key: 'episode:7:2' }, next: { key: 'episode:7:3' }, position: 600 })
    if (hasVlc) expect(vlc.requests[0]).toMatchObject({ startAt: 600, queue: expect.arrayContaining([expect.objectContaining({ key: 'episode:7:12' })]) })
  })

  it('goes on with the following episode when the one to resume was removed', async () => {
    const detail = seriesDetail(12)
    detail.seasons[0].episodes.splice(1, 1)
    sources.seriesDetail.mockResolvedValue(detail)
    const history = page.useHistoryStore()
    for (const [number, position] of [[3, 90], [2, 600]]) {
      history.recordStart(episode(number))
      history.recordProgress(episode(number), position, 2_700)
    }
    await page.usePlaybackStore().play(episode(2))
    expect(vlc.requests[0]).toMatchObject({ startAt: 90, queue: expect.any(Array) })
    expect(vlc.requests[0].queue[0].key).toBe('episode:7:3')
  })

  it('accepts a click again after the clock of the computer was moved back', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'))
    vlc.advance(5)
    await playback.syncVlc()
    vi.setSystemTime(Date.now() - 86_400_000)
    await playback.play(media('movie', '1'))
    expect(vlc.requests).toHaveLength(2)
  })

  it('shortens the queue at an episode without an address', async () => {
    resolveStreamUrl.mockImplementation((_: unknown, { id }: SavedMedia) => {
      if (id === '3') throw new Error('gone')
      return `http://provider.example/${id}`
    })
    await page.usePlaybackStore().play(episode(1))
    expect(vlc.requests[0].queue).toHaveLength(2)
  })

  it('sends a channel alone and leaves it out of "resume"', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('live', '5'))
    vlc.advance(600)
    await playback.syncVlc()
    expect(vlc.requests[0]).toMatchObject({ kind: 'live', startAt: 0, queue: [{ key: 'live:5' }] })
    const history = page.useHistoryStore()
    expect(history.recentChannels.map((entry) => entry.key)).toEqual(['live:5'])
    expect(history.resumable).toEqual([])
  })
})

describe('failures', () => {
  it('explains a missing VLC, records nothing and lets the user retry at once', async () => {
    const playback = page.usePlaybackStore()
    vlc.setMode('missing')
    await playback.play(episode(1))
    expect(playback.error?.code).toBe('vlc_not_found')
    expect(playback.openingKey).toBeNull()
    await playback.syncVlc()
    expect(playback.current).toMatchObject({ media: { key: 'episode:7:1' }, phase: 'failed' })
    expect(page.useHistoryStore().entries).toEqual([])

    vlc.setMode('ok')
    await playback.play(playback.current!.media)
    expect(playback.error).toBeNull()
    expect(playback.current?.phase).toBe('opening')
  })

  it('does not count a dead stream as watched, keeps it until dismissed, not after a reload', async () => {
    vlc.setMode('stream-fails')
    const playback = page.usePlaybackStore()
    await playback.play(episode(1))
    vlc.advance(5)
    await playback.syncVlc()
    expect(playback.current?.phase).toBe('failed')
    expect(page.useHistoryStore().lastEpisode('7')).toBeUndefined()
    await playback.stop()
    await playback.syncVlc()
    expect(playback.current).toBeNull()

    await open()
    await page.usePlaybackStore().syncVlc()
    expect(page.usePlaybackStore().current).toBeNull()
  })

  it('remembers the episode when the position cannot be read', async () => {
    vlc.setMode('untracked')
    const playback = page.usePlaybackStore()
    await playback.play(episode(4))
    vlc.advance(600)
    await playback.syncVlc()
    expect(playback.current?.tracked).toBe(false)
    expect(page.useHistoryStore().resumable[0].media.key).toBe('episode:7:4')
  })
})

describe('commands', () => {
  it('adds up quick presses on "forward"', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'), { startAt: 100 })
    vlc.advance(1)
    await playback.syncVlc()
    await Promise.all([playback.seekBy(10), playback.seekBy(10), playback.seekBy(10)])
    expect(playback.current?.position).toBeCloseTo(130, 0)
    await playback.seekTo(1_000_000)
    expect((await vlc.status())?.position).toBe(45 * MINUTE)
  })

  it('is not misled by the answer to an earlier press', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'), { startAt: 100 })
    vlc.advance(1)
    await playback.syncVlc()
    await playback.toggle()
    platform.vlc = { ...vlc, command: async (command) => { await wait(100); return vlc.command(command) } }
    const presses = [playback.seekBy(10), playback.seekBy(10)]
    await vi.advanceTimersByTimeAsync(120)
    presses.push(playback.seekBy(10))
    await vi.advanceTimersByTimeAsync(1_000)
    await Promise.all(presses)
    expect((await vlc.status())?.position).toBeCloseTo(130, 0)
  })

  it('pauses, goes to the next episode and stops', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(episode(1))
    vlc.advance(61)
    await playback.syncVlc()
    await playback.toggle()
    expect(playback.current?.phase).toBe('paused')
    await playback.playNext()
    expect(playback.current?.media.key).toBe('episode:7:2')
    expect(vlc.requests).toHaveLength(1)
    await playback.stop()
    expect(playback.current).toBeNull()
    expect((await vlc.status())?.phase).toBe('closed')
    expect(page.useHistoryStore().resumePosition('episode:7:1')).toBe(60)
  })

  it('stops a video that is still opening', async () => {
    const playback = page.usePlaybackStore()
    const opening = playback.play(media('movie', '1'))
    await playback.stop()
    await opening
    vlc.advance(10)
    await playback.syncVlc()
    expect(playback.current).toBeNull()
    expect(['closed', undefined]).toContain((await vlc.status())?.phase)
  })

  it('goes through the channels in the order that was on screen', async () => {
    const siblings = ['3', '1', '2'].map((id) => item('live', id))
    const playback = page.usePlaybackStore()
    await playback.play(media('live', '1'), { siblings })
    expect(playback.canZap).toBe(true)
    await Promise.all([playback.zap(1), playback.zap(1)])
    expect(playback.current?.media.key).toBe('live:3')
    await playback.zap(-1)
    expect(playback.current?.media.key).toBe('live:2')
  })
})

describe('following VLC', () => {
  it('shows playback again after a reload, and once more when resumed in the VLC window', async () => {
    await page.usePlaybackStore().play(episode(1))
    vlc.advance(50 * MINUTE + 1)
    await open()
    const playback = page.usePlaybackStore()
    await playback.syncVlc()
    expect(playback.current).toMatchObject({ media: { key: 'episode:7:2', title: 'Chapitre 2' }, next: { key: 'episode:7:3' }, phase: 'playing' })
    vlc.closeWindow()
    await playback.syncVlc()
    expect(playback.current).toBeNull()
  })

  it('saves the video being replaced, even when the page never saw it play', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'))
    vlc.advance(601)
    await playback.play(media('movie', '2'))
    expect(page.useHistoryStore().resumePosition('movie:1')).toBe(600)
    expect(page.useHistoryStore().resumable.map((entry) => entry.key)).toEqual(['movie:1'])
  })

  it('writes to the account that started playback, not to the active one', async () => {
    const first = page.activeAccount.value!
    const playback = page.usePlaybackStore()
    await playback.play(episode(1))
    const second = signIn(page, 'other')
    expect(playback.current).toBeNull()
    vlc.advance(50 * MINUTE + 1)
    await playback.syncVlc()
    expect(playback.current).toBeNull()
    expect(page.storage.loadData(second.id).history).toEqual([])
    expect(page.storage.loadData(first.id).history[0]).toMatchObject({ media: { key: 'episode:7:2' }, position: 5 * MINUTE })
  })

  it('does not bring back what was removed, not even after a reload', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(media('movie', '1'))
    vlc.advance(601)
    vlc.closeWindow()
    await playback.syncVlc()
    page.useHistoryStore().remove('movie:1')
    await playback.syncVlc()
    await open()
    await page.usePlaybackStore().syncVlc()
    expect(page.useHistoryStore().entries).toEqual([])
    expect(page.useHistoryStore().resumePosition('movie:1')).toBe(0)
  })

  it('never stores an address or a password', async () => {
    const playback = page.usePlaybackStore()
    await playback.play(episode(1))
    vlc.advance(100)
    await playback.syncVlc()
    const stored = Object.entries({ ...localStorage }).filter(([key]) => key !== 'zkplayer.accounts')
    expect(JSON.stringify(stored)).not.toMatch(/zk-secret|provider\.example/)
  })

  it('keeps the titles of a private sign-in out of the disk, and forgets a deleted account', async () => {
    const account = signIn(page, 'guest', false)
    await page.usePlaybackStore().play(episode(1))
    expect(localStorage.getItem('zkplayer.queues')).toBeNull()
    expect(sessionStorage.getItem('zkplayer.queues')).toContain('Falaises')
    page.closeAccountData()
    await page.storage.deleteAccount(account.id)
    await page.usePlaybackStore().syncVlc()
    expect(sessionStorage.getItem('zkplayer.queues')).toBeNull()
  })
})

it('on desktop, only says what to play', async () => {
  platform.vlc = null
  const playback = page.usePlaybackStore()
  await playback.play(episode(1), { startAt: 90 })
  expect(playback.current).toMatchObject({ media: { key: 'episode:7:1' }, position: 90, next: { key: 'episode:7:2' } })
  expect(playback.openingKey).toBeNull()
  const history = page.useHistoryStore()
  history.recordStart(episode(1))
  history.recordProgress(episode(1), 2_600, 2_700)
  expect(history.lastEpisode('7')?.key).toBe('episode:7:2')
  await playback.playNext()
  expect(playback.current?.media.key).toBe('episode:7:2')
  await playback.stop()
  expect(playback.current).toBeNull()
})
