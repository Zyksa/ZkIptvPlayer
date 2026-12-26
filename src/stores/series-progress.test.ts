import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { PlayableMedia } from '@/types/iptv'
import { isTauri } from '@/services/tauri'
import { openInVlc } from '@/services/web-relay'
import { usePlayerStore } from '@/stores/player'
import { useSeriesProgressStore } from '@/stores/series-progress'

vi.mock('@/services/tauri', () => ({ isTauri: vi.fn(() => false) }))
vi.mock('@/services/web-relay', () => ({ openInVlc: vi.fn(async () => {}) }))

const episode = (seasonNum: number, episodeNum: number, seriesId = 7): PlayableMedia => ({
  id: `series_${seriesId}_e${seasonNum}0${episodeNum}`,
  title: `Série - S${seasonNum}E${episodeNum}`,
  streamUrl: `https://example.test/series/${seasonNum}0${episodeNum}.mkv`,
  type: 'series',
  seriesId,
  seasonNum,
  episodeNum,
})

const storage = new Map<string, string>()

beforeEach(() => {
  storage.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  })
  vi.mocked(isTauri).mockReturnValue(false)
  vi.mocked(openInVlc).mockReset().mockResolvedValue(undefined)
  setActivePinia(createPinia())
})

describe('season opened for a series', () => {
  it('defaults to the first season when nothing was watched', () => {
    expect(useSeriesProgressStore().seasonToOpen(7, [1, 2, 3])).toBe(1)
  })

  it('returns the season of the last watched episode after a page reload', () => {
    useSeriesProgressStore().record(episode(5, 5))

    setActivePinia(createPinia())
    const reloaded = useSeriesProgressStore()

    expect(reloaded.seasonToOpen(7, [1, 2, 3, 4, 5, 6])).toBe(5)
    expect(reloaded.isLastWatched(episode(5, 5))).toBe(true)
    expect(reloaded.isLastWatched(episode(5, 4))).toBe(false)
  })

  it('keeps each series separate and follows the most recent episode', () => {
    const store = useSeriesProgressStore()
    store.record(episode(5, 5))
    store.record(episode(2, 1, 8))
    store.record(episode(3, 9))

    expect(store.seasonToOpen(7, [1, 2, 3, 4, 5])).toBe(3)
    expect(store.seasonToOpen(8, [1, 2])).toBe(2)
  })

  it('falls back to the first season when the watched one no longer exists', () => {
    const store = useSeriesProgressStore()
    store.record(episode(5, 5))
    expect(store.seasonToOpen(7, [1, 2])).toBe(1)
  })

  it('ignores media that is not an episode and survives corrupted storage', () => {
    storage.set('zkplayer_series_progress_v1', '{"7":{"seasonNum":"x"},"8":null')
    const store = useSeriesProgressStore()
    store.record({ id: 'series_7', title: 'Série', streamUrl: '', type: 'series', seriesId: 7 })
    expect(store.seasonToOpen(7, [1, 2])).toBe(1)
  })
})

describe('playing an episode', () => {
  it('remembers it in web mode once VLC accepted the stream', async () => {
    usePlayerStore().playMedia(episode(5, 5))
    await vi.waitFor(() => expect(useSeriesProgressStore().seasonToOpen(7, [1, 5])).toBe(5))
  })

  it('does not remember it when VLC could not be opened', async () => {
    vi.mocked(openInVlc).mockRejectedValue(new Error('VLC est introuvable.'))
    const player = usePlayerStore()
    player.playMedia(episode(5, 5))
    await vi.waitFor(() => expect(player.vlcNotice?.kind).toBe('error'))
    expect(useSeriesProgressStore().seasonToOpen(7, [1, 5])).toBe(1)
  })

  it('remembers it in the desktop app', () => {
    vi.mocked(isTauri).mockReturnValue(true)
    usePlayerStore().playMedia(episode(5, 5))
    expect(useSeriesProgressStore().seasonToOpen(7, [1, 5])).toBe(5)
  })

  it('still starts in the desktop app when storage is full', () => {
    vi.mocked(isTauri).mockReturnValue(true)
    localStorage.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    const player = usePlayerStore()

    expect(() => player.playMedia(episode(5, 5))).not.toThrow()
    expect(player.currentMedia?.id).toBe(episode(5, 5).id)
    expect(useSeriesProgressStore().seasonToOpen(7, [1, 5])).toBe(5)
  })

  it('reports VLC playback as started in web mode when storage is full', async () => {
    localStorage.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    const player = usePlayerStore()

    player.playMedia(episode(5, 5))

    await vi.waitFor(() => expect(player.vlcNotice?.kind).toBe('success'))
  })
})
