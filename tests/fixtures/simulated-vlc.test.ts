import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { VlcPlayRequest } from '../../src/contracts'
import { createSimulatedVlc } from './simulated-vlc.mjs'

const request = (count = 3, patch: Partial<VlcPlayRequest> = {}): VlcPlayRequest => ({
  scope: 'account-1',
  kind: 'vod',
  queue: Array.from({ length: count }, (_, i) => ({ key: `episode:1:${i + 1}`, url: `http://tv.example/${i + 1}.mkv`, title: `Épisode ${i + 1}` })),
  startAt: 0,
  options: { hardwareDecoding: true, networkCachingMs: 1500 },
  ...patch,
})

beforeEach(() => {
  vi.useFakeTimers()
  return () => vi.useRealTimers()
})

describe('createSimulatedVlc', () => {
  it('plays from the requested position and follows the clock', async () => {
    const vlc = createSimulatedVlc({ durationSec: 100 })
    const { session, previous } = await vlc.play(request(1, { startAt: 30 }))
    expect(session).toMatchObject({ phase: 'opening', position: 30, duration: 100, tracked: true, scope: 'account-1' })
    expect(previous).toBeNull()

    vi.advanceTimersByTime(11_000)
    expect(await vlc.status()).toMatchObject({ phase: 'playing', position: 40, hasNext: false })
  })

  it('chains the queue unattended, and keeps the position of every item', async () => {
    const vlc = createSimulatedVlc({ durationSec: 100, openingMs: 0 })
    await vlc.play(request(3))
    vlc.advance(250)
    const session = await vlc.status()
    expect(session).toMatchObject({ phase: 'playing', currentKey: 'episode:1:3', position: 50, hasNext: false })
    expect(session?.positions.map(({ key, position }) => [key, position])).toEqual([
      ['episode:1:1', 100], ['episode:1:2', 100], ['episode:1:3', 50],
    ])
    vlc.advance(50)
    expect(await vlc.status()).toMatchObject({ phase: 'ended', position: 100 })
  })

  it('returns the previous session when another one starts', async () => {
    const vlc = createSimulatedVlc({ openingMs: 0 })
    await vlc.play(request(1))
    vlc.advance(60)
    const { session, previous } = await vlc.play(request(1, { scope: 'account-2' }))
    expect(previous).toMatchObject({ scope: 'account-1', position: 60 })
    expect(session.id).not.toBe(previous?.id)
  })

  it('obeys commands', async () => {
    const vlc = createSimulatedVlc({ durationSec: 100, openingMs: 0 })
    expect(await vlc.command({ type: 'toggle' })).toBeNull()
    await vlc.play(request(2))
    expect(await vlc.command({ type: 'seek', position: 70 })).toMatchObject({ position: 70 })
    expect(await vlc.command({ type: 'toggle' })).toMatchObject({ phase: 'paused' })
    vlc.advance(20)
    expect(await vlc.command({ type: 'toggle' })).toMatchObject({ phase: 'playing', position: 70 })
    expect(await vlc.command({ type: 'next' })).toMatchObject({ currentKey: 'episode:1:2', position: 0 })
    expect(await vlc.command({ type: 'stop' })).toMatchObject({ phase: 'closed' })
  })

  it('never ends a live channel', async () => {
    const vlc = createSimulatedVlc({ openingMs: 0 })
    await vlc.play(request(1, { kind: 'live' }))
    vlc.advance(100_000)
    expect(await vlc.status()).toMatchObject({ phase: 'playing', duration: 0, position: 100_000 })
  })

  it('simulates each breakdown', async () => {
    const missing = createSimulatedVlc({ mode: 'missing' })
    expect(await missing.check()).toEqual({ installed: false, version: null })
    await expect(missing.play(request())).rejects.toMatchObject({ code: 'vlc_not_found' })

    await expect(createSimulatedVlc({ mode: 'launch-fails' }).play(request())).rejects.toMatchObject({ code: 'vlc_failed' })

    const deadStream = createSimulatedVlc({ mode: 'stream-fails' })
    await deadStream.play(request())
    deadStream.advance(2)
    expect(await deadStream.status()).toMatchObject({ phase: 'failed' })

    const untracked = createSimulatedVlc({ mode: 'untracked' })
    await untracked.play(request())
    untracked.advance(60)
    expect(await untracked.status()).toMatchObject({ phase: 'playing', tracked: false, position: 0, positions: [] })

    const closed = createSimulatedVlc()
    await closed.play(request())
    closed.advance(61)
    closed.closeWindow()
    closed.advance(60)
    expect(await closed.status()).toMatchObject({ phase: 'closed', position: 60 })
  })
})
