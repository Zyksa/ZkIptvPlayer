import { vi } from 'vitest'
import type { DesktopStreamRequest, DesktopStreamStatus } from '@/contracts'

function ranges(...pairs: [number, number][]): TimeRanges {
  return { length: pairs.length, start: (index) => pairs[index][0], end: (index) => pairs[index][1] }
}

/** A video element driven by the test. */
export class FakeVideo extends EventTarget {
  crossOrigin: string | null = null
  preload = ''
  volume = 1
  muted = false
  defaultPlaybackRate = 1
  playbackRate = 1
  paused = true
  ended = false
  seeking = false
  readyState = 0
  duration = NaN
  currentTime = 0
  videoWidth = 1_280
  error: { code: number } | null = null
  buffered = ranges()
  seekable = ranges()
  /** Every address given to the element. */
  sources: string[] = []

  get src() { return this.sources.at(-1) ?? '' }
  set src(url: string) {
    this.sources.push(url)
    this.load()
  }

  load() {
    Object.assign(this, { paused: true, ended: false, seeking: false, readyState: 0, duration: NaN, currentTime: 0, error: null })
    this.playbackRate = this.defaultPlaybackRate
    this.buffered = ranges()
  }
  removeAttribute() {}
  play = vi.fn(async () => {
    if (!this.paused) return
    this.paused = false
    this.emit('play')
  })
  pause() {
    if (this.paused) return
    this.paused = true
    this.emit('pause')
  }

  emit(...types: string[]) {
    for (const type of types) this.dispatchEvent(new Event(type))
  }

  /** The first image arrives. */
  show({ duration = 12, seekable = 0 } = {}) {
    Object.assign(this, { duration, readyState: 1, seekable: seekable > 0 ? ranges([0, seekable]) : ranges() })
    this.emit('durationchange', 'loadedmetadata')
    this.readyState = 4
    this.buffered = ranges([0, 12])
    this.emit('loadeddata', 'canplay', 'playing')
  }
  playUntil(time: number) {
    this.currentTime = time
    this.buffered = ranges([Math.max(0, time - 60), time + 12])
    this.emit('timeupdate')
  }
  fail(code: number) {
    this.error = { code }
    this.emit('error')
  }
  end() {
    this.ended = true
    this.paused = true
    this.emit('timeupdate', 'pause', 'ended')
  }

  get element() { return this as unknown as HTMLVideoElement }
}

const OPENING: DesktopStreamStatus = { phase: 'opening', durationSec: null, startOffsetSec: null, audioTracks: [], error: null }

/** The Rust side: one session at a time. */
export class FakeBridge {
  opened: DesktopStreamRequest[] = []
  status: DesktopStreamStatus = OPENING
  hasFfmpeg = true
  /** Status of the next sessions, by their mode. By default they stay silent. */
  answers: Partial<Record<DesktopStreamRequest['mode'], Partial<DesktopStreamStatus>>> = {}
  current: string | null = null

  openStream = vi.fn(async (request: DesktopStreamRequest) => {
    this.opened.push(request)
    this.current = `s${this.opened.length}`
    this.status = { ...OPENING, ...this.answers[request.mode] }
    return { sessionId: this.current, playUrl: `http://127.0.0.1:1/${this.current}` }
  })
  streamStatus = vi.fn(async (sessionId: string) => {
    if (sessionId !== this.current) throw new Error('cancelled')
    return this.status
  })
  closeStream = vi.fn(async (sessionId: string) => {
    if (sessionId === this.current) this.current = null
  })
  ffmpegStatus = vi.fn(async () => ({
    available: this.hasFfmpeg, version: null, phase: 'idle' as const, downloadedBytes: 0, totalBytes: 0, error: null,
  }))

  get modes() { return this.opened.map(({ mode }) => mode) }
}
