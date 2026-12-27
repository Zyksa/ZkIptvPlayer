// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountData, HistoryStore, SavedMedia } from '@/contracts'
import { createSources, episode, media, openPage, signIn, type Page } from './test-support'

vi.mock('@/platform', () => ({ getPlatform: vi.fn() }))
vi.mock('@/provider', () => ({ resolveStreamUrl: vi.fn() }))

let page: Page
let history: HistoryStore
let clock = 1_790_000_000_000

/** Watches a video from its first image. */
function watch(video: SavedMedia, position: number, duration = 2_700) {
  vi.setSystemTime(clock += 60_000)
  history.recordStart(video)
  vi.setSystemTime(clock += 60_000)
  history.recordProgress(video, position, duration)
}
function save(change: Partial<AccountData>) {
  page.changeActiveData((data) => ({ ...data, ...change }))
}

beforeEach(async () => {
  vi.useFakeTimers({ now: clock })
  localStorage.clear()
  page = await openPage()
  const account = signIn(page)
  page.rememberQueue(account.id, [1, 2, 3, 4].map((number) => episode(number)))
  history = page.useHistoryStore()
  return () => {
    page.closeAccountData()
    vi.useRealTimers()
  }
})

describe('rules', () => {
  it('keeps nothing below 10 seconds and finishes at 95 %', () => {
    watch(media('movie', '1'), 9)
    expect(history.mark('movie:1')).toBeUndefined()
    expect(history.resumable).toEqual([])
    expect(history.entries).toHaveLength(1)
    watch(media('movie', '1'), 2_564)
    expect(history.resumePosition('movie:1')).toBe(2_564)
    watch(media('movie', '1'), 2_565)
    expect(history.mark('movie:1')?.finished).toBe(true)
    expect(history.resumePosition('movie:1')).toBe(0)
    expect(history.resumable).toEqual([])
    expect(history.entries).toHaveLength(1)
  })

  it('holds one entry per series, most recent content first', () => {
    watch(episode(1), 2_700)
    watch(media('movie', '1'), 600)
    watch(episode(2), 300)
    expect(history.entries.map((entry) => entry.key)).toEqual(['series:7', 'movie:1'])
    expect(history.resumable[0]).toMatchObject({ media: { key: 'episode:7:2' }, position: 300 })
  })

  it('leaves "resume" after the last episode', () => {
    watch(episode(4), 2_700)
    expect(history.resumable).toEqual([])
    expect(history.lastEpisode('7')?.key).toBe('episode:7:4')
  })

  it('watching an old episode again makes it current and keeps the other marks', () => {
    for (const number of [1, 2, 3]) watch(episode(number), 2_700)
    vi.setSystemTime(clock += 60_000)
    history.recordStart(episode(1))
    expect(history.lastEpisode('7')?.key).toBe('episode:7:1')
    expect(history.mark('episode:7:1')?.finished).toBe(true)
    history.recordProgress(episode(1), 400, 2_700)
    expect(history.resumePosition('episode:7:1')).toBe(400)
    expect([2, 3].map((number) => history.mark(`episode:7:${number}`)?.finished)).toEqual([true, true])
  })

  it('tells a series watched again from an episode just finished', () => {
    for (const number of [1, 2, 3]) watch(episode(number), 2_700)
    watch(episode(1), 2_700)
    // Seen long ago, but not yet this time.
    expect(history.lastEpisode('7')?.key).toBe('episode:7:2')
    expect(history.isLastEpisodeFinished('7')).toBe(false)
    watch(episode(4), 2_700)
    expect(history.isLastEpisodeFinished('7')).toBe(true)
    expect(history.isLastEpisodeFinished('unknown')).toBe(false)
  })

  it('goes on recording after the clock of the computer was moved back', () => {
    const now = clock
    vi.setSystemTime(now + 400 * 86_400_000)
    history.recordStart(episode(1))
    history.recordProgress(episode(1), 300, 2_700)
    vi.setSystemTime(now)
    history.recordProgress(episode(1), 600, 2_700)
    expect(history.resumePosition('episode:7:1')).toBe(600)
    history.recordStart(episode(2))
    expect(history.lastEpisode('7')?.key).toBe('episode:7:2')
  })

  it('goes on following VLC after the clock was moved back', () => {
    const now = clock
    const report = (position: number, updatedAt: number) => page.recordVlcSession({
      id: 's', scope: page.activeAccount.value!.id, kind: 'vod', phase: 'playing', tracked: true, currentKey: 'episode:7:1',
      position, duration: 2_700, hasNext: false, positions: [{ key: 'episode:7:1', position, duration: 2_700, updatedAt }], updatedAt,
    })
    vi.setSystemTime(now + 400 * 86_400_000)
    report(300, Date.now())
    vi.setSystemTime(now)
    report(600, Date.now())
    expect(history.resumePosition('episode:7:1')).toBe(600)

    history.remove(history.entries[0].key)
    report(600, Date.now())
    expect(history.entries, 'what was removed stays away').toEqual([])
  })

  it('an older report of VLC adds its mark without replacing a more recent episode', () => {
    const scope = page.activeAccount.value!.id
    const before = clock
    watch(episode(3), 300)
    const position = { key: 'episode:7:1', position: 2_700, duration: 2_700, updatedAt: before }
    page.recordVlcSession({
      id: 's', scope, kind: 'vod', phase: 'ended', tracked: true, currentKey: position.key,
      position: 2_700, duration: 2_700, hasNext: false, positions: [position], updatedAt: before,
    })
    expect(history.mark('episode:7:1')?.finished).toBe(true)
    expect(history.lastEpisode('7')?.key).toBe('episode:7:3')
  })

  it('a last save made while closing goes to the account it belongs to', () => {
    const first = page.activeAccount.value!
    history.recordStart(media('movie', '1'))
    const second = signIn(page, 'other')
    history.recordProgress(media('movie', '1'), 600, 2_700)
    expect(page.storage.loadData(second.id).history).toEqual([])
    expect(page.storage.loadData(first.id).watched['movie:1'].position).toBe(600)
  })
})

describe('removal', () => {
  it('removes a film with its position, and puts both back', () => {
    watch(media('movie', '1'), 600)
    const undo = history.remove('movie:1')
    expect(history.entries).toEqual([])
    expect(history.resumePosition('movie:1')).toBe(0)
    undo()
    expect(history.entries).toHaveLength(1)
    expect(history.resumePosition('movie:1')).toBe(600)
  })

  it('removes a series but keeps its episodes seen', () => {
    watch(episode(1), 2_700)
    watch(episode(2), 300)
    history.remove('series:7')
    expect(history.entries).toEqual([])
    expect(history.resumePosition('episode:7:2')).toBe(0)
    expect(history.mark('episode:7:1')?.finished).toBe(true)
  })

  it('clears everything, and undo keeps what was watched since', () => {
    watch(media('movie', '1'), 600)
    watch(episode(1), 2_700)
    const undo = history.clear()
    expect(history.entries).toEqual([])
    expect(history.mark('episode:7:1')).toBeUndefined()
    watch(media('movie', '1'), 900)
    undo()
    expect(history.entries.map((entry) => entry.key)).toEqual(['movie:1', 'series:7'])
    expect(history.resumePosition('movie:1')).toBe(900)
  })
})

describe('entries of version 1', () => {
  const old: SavedMedia = { key: 'episode:7:3', kind: 'episode', id: '3', title: 'Saison 1', seriesId: '7', season: 1 }
  beforeEach(() => save({ history: [{ key: 'series:7', media: old, position: 0, duration: 0, finished: false, updatedAt: 0 }] }))

  it('are resumable, with an unknown date', () => {
    expect(history.resumable).toHaveLength(1)
    expect(page.lastPlayedAt(history.resumable[0])).toBeNull()
  })

  it('are completed from the catalog and saved', async () => {
    const sources = createSources()
    await page.useHistoryStore().completeFromCatalog(sources)
    expect(history.entries[0]).toMatchObject({ updatedAt: 0, media: { title: 'Chapitre 3', seriesTitle: 'Les Falaises', season: 1, episode: 3 } })
    await page.useHistoryStore().completeFromCatalog(sources)
    expect(sources.seriesDetail).toHaveBeenCalledTimes(1)
  })

  it('at least receive the series title when the provider does not answer', async () => {
    const sources = createSources()
    sources.seriesDetail.mockRejectedValue(new Error('offline'))
    await page.useHistoryStore().completeFromCatalog(sources)
    expect(history.entries[0].media).toMatchObject({ title: 'Saison 1', seriesTitle: 'Les Falaises' })
  })
})
