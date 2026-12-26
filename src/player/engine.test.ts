import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError } from '@/contracts'
import { createPlayerEngine, type PlayerEngine } from './engine'
import { FakeBridge, FakeVideo } from './test-support'
import type { PlayerSource, ResolvedStream } from './types'

const { attachHls } = vi.hoisted(() => ({ attachHls: vi.fn() }))
vi.mock('./hls', () => ({ attachHls }))

const HOUR_10 = 4_200
const FILM = 'http://a.test/movie/u/p/7.mkv'
const CHANNEL = 'http://a.test/live/u/p/3.ts'

let video: FakeVideo
let bridge: FakeBridge
let engine: PlayerEngine

beforeEach(() => {
  vi.useFakeTimers()
  attachHls.mockReset().mockResolvedValue(null)
  video = new FakeVideo()
  bridge = new FakeBridge()
  engine = createPlayerEngine({ bridge, settings: () => ({ bufferLevel: 'normal', hardwareDecoding: true }) })
  engine.attach(video.element)
})
afterEach(() => {
  engine.dispose()
  vi.useRealTimers()
})

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms)

function open(url: string, patch: Partial<PlayerSource> = {}, stream: Partial<ResolvedStream> = {}) {
  engine.open({ kind: 'vod', startAt: 0, resolve: async () => ({ url, ...stream }), ...patch })
  return settle()
}

/** A film of two hours that FFmpeg reads well. */
async function openFilm(startAt = 0) {
  bridge.answers.remux = { phase: 'streaming', durationSec: 7_200, startOffsetSec: startAt }
  await open(FILM, { startAt })
  video.show()
  await settle(300)
}

describe('ways of playing', () => {
  it('tries each one once, then fails with the first reason', async () => {
    bridge.answers = {
      remux: { phase: 'failed', error: { code: 'unsupported' } },
      h264: { phase: 'failed', error: { code: 'unsupported' } },
      hls: { phase: 'failed', error: { code: 'http', status: 404 } },
    }
    await open(FILM)
    await settle(60_000)
    expect(bridge.modes).toEqual(['remux', 'h264', 'hls'])
    expect(bridge.opened[2].url).toBe('http://a.test/movie/u/p/7.m3u8')
    expect(engine.state).toMatchObject({ phase: 'failed', failure: { code: 'unsupported' }, canTryAnother: false })
    expect(bridge.current).toBeNull()
  })

  it('never loops on an address without extension', async () => {
    bridge.answers.remux = { phase: 'failed', error: { code: 'unsupported' } }
    bridge.answers.hls = { phase: 'failed', error: { code: 'unsupported' } }
    await open('http://a.test/channel', { kind: 'live' })
    await settle(10 * 60_000)
    expect(bridge.opened.map(({ mode, url }) => [mode, url])).toEqual([
      ['remux', 'http://a.test/channel'], ['hls', 'http://a.test/channel'],
    ])
    expect(engine.state.phase).toBe('failed')
  })

  it('fails after 15 seconds on a silent stream, without another connection', async () => {
    await open(CHANNEL, { kind: 'live' })
    await settle(14_900)
    expect(engine.state.phase).toBe('opening')
    await settle(200)
    expect(engine.state).toMatchObject({ phase: 'failed', failure: { code: 'timeout' }, canTryAnother: true })
    expect(bridge.modes).toEqual(['remux'])

    engine.tryAnother()
    await settle(500)
    expect(engine.state.phase).toBe('opening')
    expect(bridge.modes).toEqual(['remux', 'hls'])
  })

  it('goes on to the next one when something arrives that gives no image', async () => {
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 0 }
    await open(CHANNEL, { kind: 'live' })
    await settle(15_100)
    expect(bridge.modes).toEqual(['remux', 'hls'])
  })

  it.each([401, 403, 404])('stops at once when the provider answers %i', async (status) => {
    bridge.answers.remux = { phase: 'failed', error: { code: 'http', status } }
    await open(FILM)
    await settle(60_000)
    expect(bridge.modes).toEqual(['remux'])
    expect(engine.state.failure).toEqual({ code: 'http', status })
  })

  it('converts a film whose image cannot be decoded, and accepts one that has none', async () => {
    video.videoWidth = 0
    bridge.answers = { remux: { phase: 'streaming', startOffsetSec: 0 }, h264: { phase: 'streaming', startOffsetSec: 0 } }
    await open('http://a.test/films/x.mkv')
    video.show()
    await settle()
    expect(bridge.modes).toEqual(['remux', 'h264'])
    expect(engine.state.phase).toBe('opening')
    video.show()
    await settle()
    expect(engine.state).toMatchObject({ phase: 'playing', soundOnly: true })
  })

  it('keeps a radio playing, and lets the user ask for the image of a channel', async () => {
    video.videoWidth = 0
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 0 }
    await open(CHANNEL, { kind: 'live' })
    video.show()
    expect(engine.state).toMatchObject({ phase: 'playing', soundOnly: true, canTryAnother: true })
    engine.tryAnother()
    await settle()
    expect(bridge.modes).toEqual(['remux', 'hls'])
  })

  it('copies the sound only while nothing has failed', async () => {
    await open('http://a.test/films/x.mp4', {}, { videoCodec: 'h264', audioCodec: 'aac' })
    video.fail(4)
    await settle()
    expect(bridge.opened.map(({ mode, copyAudio }) => [mode, copyAudio])).toEqual([['direct', true], ['remux', false]])
  })

  it('starts with the file itself without FFmpeg, and explains the failure', async () => {
    bridge.hasFfmpeg = false
    bridge.answers.direct = { phase: 'failed', error: { code: 'unsupported' } }
    await open('http://a.test/films/x.mkv')
    expect(engine.state.limited).toBe(true)
    await settle(1_000)
    // The address may still be a playlist.
    expect(bridge.modes).toEqual(['direct', 'hls'])
    video.fail(4)
    await settle()
    expect(engine.state.failure).toEqual({ code: 'ffmpeg_missing' })
  })

  it('gives up FFmpeg when it turns out to be missing', async () => {
    bridge.answers.remux = { phase: 'failed', error: { code: 'ffmpeg_missing' } }
    await open('http://a.test/films/x.mkv')
    await settle(600)
    expect(bridge.modes).toEqual(['remux', 'direct'])
  })

  it('fails with the reason when there is no address to open', async () => {
    engine.open({ kind: 'live', startAt: 0, resolve: async () => { throw new AppError('not_in_playlist') } })
    await settle()
    expect(engine.state).toMatchObject({ phase: 'failed', failure: { code: 'not_in_playlist' }, canTryAnother: false })
    expect(bridge.opened).toEqual([])
  })
})

describe('position', () => {
  it('goes on at 1 h 10 after a decoding error', async () => {
    await openFilm(3_600)
    video.playUntil(HOUR_10 - 3_600)
    expect(engine.state.position).toBe(HOUR_10)
    video.fail(3)
    await settle()
    expect(bridge.opened.at(-1)).toMatchObject({ mode: 'h264', startAt: HOUR_10 })
    expect(engine.state).toMatchObject({ phase: 'buffering', position: HOUR_10 })
  })

  it('counts from the real start of the stream', async () => {
    bridge.answers.remux = { phase: 'streaming', durationSec: 7_200, startOffsetSec: 3_594 }
    await open(FILM, { startAt: 3_600 })
    video.show()
    await settle()
    video.playUntil(10)
    expect(engine.state.position).toBe(3_604)
  })

  it('prefers the length read by FFmpeg, and waits for one to allow the bar', async () => {
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 0 }
    await open(FILM)
    video.show({ duration: 4 })
    await settle()
    expect(engine.state).toMatchObject({ duration: null, seekable: false })
    bridge.status = { ...bridge.status, durationSec: 7_200 }
    await settle(2_000)
    expect(engine.state).toMatchObject({ duration: 7_200, seekable: true })
  })
})

describe('jumps', () => {
  it('opens the stream once for 20 presses', async () => {
    await openFilm()
    for (let press = 0; press < 20; press++) {
      engine.seekBy(10)
      await settle(50)
    }
    expect(engine.state.position).toBe(200)
    expect(bridge.opened).toHaveLength(1)
    await settle(300)
    expect(bridge.opened).toHaveLength(2)
    expect(bridge.opened[1]).toMatchObject({ mode: 'remux', startAt: 200 })
  })

  it('stays in what the element already holds', async () => {
    await openFilm()
    video.playUntil(50)
    engine.seekBy(-10)
    await settle(300)
    expect(video.currentTime).toBe(40)
    expect(bridge.opened).toHaveLength(1)
  })

  it('ignores them on a channel', async () => {
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 0 }
    await open(CHANNEL, { kind: 'live' })
    video.show()
    video.playUntil(1_800)
    engine.seekBy(10)
    engine.seekTo(3)
    await settle(1_000)
    expect(bridge.opened).toHaveLength(1)
    expect(engine.state.position).toBe(1_800)
  })

  it('stays paused, and silent until the new sound is clean', async () => {
    await openFilm()
    engine.pause()
    engine.seekTo(3_000)
    await settle(300)
    expect(video.muted).toBe(true)
    video.show()
    await settle(200)
    expect(video.muted).toBe(true)
    await settle(100)
    expect(video.muted).toBe(false)
    expect(video.paused).toBe(true)
    expect(engine.state.phase).toBe('paused')
  })

  it('leaves the file itself for FFmpeg when the server cannot jump', async () => {
    await open('http://a.test/x.mp4', { startAt: 600 }, { videoCodec: 'avc1', audioCodec: 'aac', duration: 5_000 })
    video.show({ duration: 5_000 })
    await settle()
    expect(bridge.opened.map(({ mode, startAt }) => [mode, startAt])).toEqual([['direct', 600], ['remux', 600]])
  })
})

describe('cuts and end', () => {
  it('reconnects a film cut in the middle, and ends it near its end', async () => {
    await openFilm()
    video.playUntil(1_000)
    video.end()
    bridge.answers.remux = { ...bridge.status, startOffsetSec: 1_000 }
    await settle(500)
    expect(bridge.opened).toHaveLength(2)
    expect(bridge.opened[1]).toMatchObject({ mode: 'remux', startAt: 1_000 })
    expect(engine.state.paused).toBe(false)

    video.show()
    await settle()
    video.playUntil(6_190)
    video.end()
    await settle()
    expect(engine.state).toMatchObject({ phase: 'ended', position: 7_200, paused: true })
    expect(bridge.current).toBeNull()
  })

  it('accepts the end when nothing more comes from the same place', async () => {
    await openFilm()
    video.playUntil(1_000)
    video.end()
    bridge.answers.remux = { phase: 'ended', durationSec: 7_200 }
    await settle(500)
    video.fail(4)
    await settle()
    expect(engine.state.phase).toBe('ended')
  })

  it('does not take a refusal for the end after a cut', async () => {
    await openFilm()
    video.playUntil(1_000)
    video.end()
    bridge.answers.remux = { phase: 'failed', durationSec: 7_200, error: { code: 'unsupported' } }
    bridge.answers.h264 = { phase: 'failed', error: { code: 'unsupported' } }
    bridge.answers.hls = { phase: 'failed', error: { code: 'unsupported' } }
    await settle(5_000)
    expect(engine.state).toMatchObject({ phase: 'failed', position: 1_000 })
  })

  it('stops reconnecting a channel that keeps falling', async () => {
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 0 }
    await open(CHANNEL, { kind: 'live' })
    video.show()
    for (let cut = 0; cut < 10; cut++) {
      video.fail(2)
      await settle(5_000)
      if (engine.state.phase === 'failed') break
      video.show()
    }
    expect(bridge.opened).toHaveLength(4)
    expect(engine.state).toMatchObject({ phase: 'failed', failure: { code: 'network' } })
  })

  it('plays what it holds of a cut stream, then reconnects at once', async () => {
    await openFilm()
    video.playUntil(100)
    bridge.status = { ...bridge.status, phase: 'failed', error: { code: 'network' } }
    await settle(20_000)
    expect(bridge.opened).toHaveLength(1)
    video.playUntil(112)
    video.readyState = 2
    video.emit('waiting')
    await settle(1_500)
    expect(bridge.opened[1]).toMatchObject({ mode: 'remux', startAt: 112 })
  })

  it('reconnects when nothing arrives any more', async () => {
    await openFilm()
    video.playUntil(100)
    video.readyState = 2
    video.emit('waiting')
    await settle(10_000)
    video.emit('progress')
    await settle(10_000)
    expect(bridge.opened).toHaveLength(1)
    await settle(6_000)
    expect(bridge.opened[1]).toMatchObject({ startAt: 100 })
  })

  it('plays again from the start after the end', async () => {
    await openFilm(7_100)
    video.playUntil(100)
    video.end()
    await settle()
    engine.toggle()
    await settle()
    expect(bridge.opened.at(-1)).toMatchObject({ startAt: 0 })
  })
})

describe('commands', () => {
  it('follows a pause made outside of the player', async () => {
    await openFilm()
    expect(engine.state.phase).toBe('playing')
    video.pause()
    expect(engine.state).toMatchObject({ phase: 'paused', paused: true })
    void video.play()
    expect(engine.state).toMatchObject({ phase: 'playing', paused: false })
  })

  it('keeps volume, silence and speed from one content to the next, except the speed of a channel', async () => {
    engine.setVolume(0.35)
    engine.setSpeed(1.5)
    engine.setMuted(true)
    await openFilm()
    expect(video).toMatchObject({ volume: 0.35, muted: true, playbackRate: 1.5 })
    await open(CHANNEL, { kind: 'live' })
    await settle(300)
    expect(video.playbackRate).toBe(1)
    expect(engine.state.speed).toBe(1.5)
    engine.setVolume(0.45)
    expect(video.muted).toBe(false)
  })

  it('opens the chosen sound track at the same position', async () => {
    const audioTracks = [{ index: 0, language: 'fre' }, { index: 1, language: 'eng', codec: 'aac' }]
    bridge.answers.remux = { phase: 'streaming', durationSec: 7_200, startOffsetSec: 0, audioTracks }
    await open(FILM)
    video.show()
    video.playUntil(300)
    engine.selectAudioTrack(1)
    await settle()
    expect(bridge.opened.at(-1)).toMatchObject({ audioTrack: 1, startAt: 300, copyAudio: true })
    expect(engine.state.audioTracks).toHaveLength(2)
  })

  it('opens only the last of several quick channels', async () => {
    for (let id = 1; id <= 6; id++) await open(`http://a.test/live/u/p/${id}.ts`, { kind: 'live' })
    await settle(300)
    expect(bridge.opened.map(({ url }) => url)).toEqual(['http://a.test/live/u/p/1.ts', 'http://a.test/live/u/p/6.ts'])
  })

  it('leaves no session behind when closed while opening', async () => {
    let answer = () => {}
    bridge.openStream.mockImplementationOnce(async (request) => {
      await new Promise<void>((resolve) => { answer = resolve })
      bridge.opened.push(request)
      bridge.current = 'late'
      return { sessionId: 'late', playUrl: 'http://127.0.0.1:1/late' }
    })
    await open(FILM)
    engine.close()
    answer()
    await settle()
    expect(bridge.current).toBeNull()
    expect(video.sources).toEqual([])
    expect(engine.state.phase).toBe('idle')
  })

  it('lets go of the connection, then opens it again where it was', async () => {
    await openFilm()
    video.playUntil(500)
    await engine.suspend()
    expect(bridge.current).toBeNull()
    expect(engine.state).toMatchObject({ phase: 'paused', position: 500 })
    engine.play()
    await settle()
    expect(bridge.opened.at(-1)).toMatchObject({ startAt: 500 })
  })

  it('starts everything again on retry, at the same position', async () => {
    await openFilm()
    video.playUntil(500)
    bridge.answers.remux = { phase: 'failed', error: { code: 'http', status: 403 } }
    video.fail(2)
    await settle(1_000)
    expect(engine.state.phase).toBe('failed')
    bridge.answers.remux = { phase: 'streaming', startOffsetSec: 500, durationSec: 7_200 }
    engine.retry()
    await settle(300)
    expect(bridge.opened.at(-1)).toMatchObject({ mode: 'remux', startAt: 500 })
  })
})

it('never puts the address in the state', async () => {
  await open(FILM)
  await settle(20_000)
  expect(JSON.stringify(engine.state)).not.toContain('a.test')
})
