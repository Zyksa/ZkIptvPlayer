import { shallowReactive } from 'vue'
import { AppError, type DesktopBridge, type DesktopStreamStatus, type Preferences } from '@/contracts'
import { attachHls, type HlsLink } from './hls'
import { isAac, listMethods, methodKey, type Method } from './methods'
import type { FailureCode, PlayerFailure, PlayerSource, PlayerState, ResolvedStream } from './types'

/** Without an image by then, this way of playing is given up. FFmpeg alone analyses for 5 seconds. */
const FIRST_IMAGE_MS = 15_000
const FIRST_IMAGE_H264_MS = 25_000
/** Playback stopped and nothing arrives any more. */
const STALL_MS = 15_000
/** Quick presses are added up: only the last position is opened. */
const SETTLE_MS = 300
/** Hides the crackle of a restarted FFmpeg. */
const SEEK_MUTE_MS = 250
const POLL_OPENING_MS = 500
const POLL_PLAYING_MS = 2_000
const POLL_BUFFERING_MS = 1_000
/** A stream that carries neither a duration nor a track has nothing more to tell. */
const MAX_PLAYING_POLLS = 5
/** One entry per reconnection in a row. */
const RECONNECT_DELAYS_MS = [500, 2_000, 5_000]
/** Played without a cut: the reconnections are forgotten. */
const STABLE_S = 30

const BUFFER_MB: Record<Preferences['bufferLevel'], number> = { short: 16, normal: 64, long: 128, very_long: 256 }
const HLS_BUFFER_S: Record<Preferences['bufferLevel'], number> = { short: 15, normal: 30, long: 60, very_long: 120 }

const MEDIA_ERRORS: Record<number, FailureCode> = { 2: 'network', 3: 'decode', 4: 'unsupported' }

export interface EngineOptions {
  bridge: Pick<DesktopBridge, 'openStream' | 'streamStatus' | 'closeStream' | 'ffmpegStatus'>
  /** Read at each opening. */
  settings(): Pick<Preferences, 'bufferLevel' | 'hardwareDecoding'>
}

export interface PlayerEngine {
  /** Changes by itself; to be read only. */
  readonly state: Readonly<PlayerState>
  /** Can be called before or after `open`. */
  attach(video: HTMLVideoElement): void
  /** Replaces what is playing. */
  open(source: PlayerSource): void
  toggle(): void
  play(): void
  pause(): void
  seekTo(position: number): void
  seekBy(seconds: number): void
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  setSpeed(speed: number): void
  selectAudioTrack(id: number | null): void
  selectSubtitleTrack(id: number | null): void
  /** Starts everything again, from the current position. */
  retry(): void
  /** Tries the next way of playing, including the unlikely ones. Without effect unless `canTryAnother`. */
  tryAnother(): void
  /** Lets go of the connection and keeps the position. `play` opens the stream again. */
  suspend(): Promise<void>
  close(): void
  dispose(): void
}

interface Content {
  source: PlayerSource
  stream: ResolvedStream | null
  ffmpeg: boolean
  unsupported: boolean
  exhaustive: boolean
  tried: Set<string>
  /** Set once a method was started. */
  method: Method | null
  /** The current method has already shown an image. */
  works: boolean
  audioCopyRefused: boolean
  reconnections: number
  /** Where the stream stopped before its end. */
  cutAt: number | null
  firstFailure: PlayerFailure | null
  streamDuration: number | null
}

/** One opening of a stream. */
interface Run {
  method: Method
  startAt: number
  sessionId: string | null
  /** The video element plays this run: its events are about it. */
  attached: boolean
  shown: boolean
  /** Failed or finished. What the video element still says no longer matters. */
  over: boolean
  /** Position in the film of the start of the stream. */
  offset: number
  offsetKnown: boolean
  polls: number
  hls: HlsLink | null
  guard?: ReturnType<typeof setTimeout>
  poll?: ReturnType<typeof setTimeout>
  stall?: ReturnType<typeof setTimeout>
}

function initialState(): PlayerState {
  return {
    phase: 'idle', kind: 'vod', paused: false, started: false,
    position: 0, duration: null, seekable: false,
    volume: 1, muted: false, speed: 1,
    audioTracks: [], audioTrack: null, subtitleTracks: [], subtitleTrack: null,
    mode: null, limited: false, failure: null, soundOnly: false, canTryAnother: false,
  }
}

/** The video element can move by itself, without opening the stream again. */
const isNative = ({ mode }: Method) => mode === 'direct' || mode === 'hls'

function holds(ranges: TimeRanges, time: number): boolean {
  for (let index = 0; index < ranges.length; index++) {
    if (time >= ranges.start(index) && time < ranges.end(index)) return true
  }
  return false
}

export function createPlayerEngine({ bridge, settings }: EngineOptions): PlayerEngine {
  const state = shallowReactive(initialState())
  const listeners = new AbortController()
  let video: HTMLVideoElement | null = null
  let content: Content | null = null
  let run: Run | null = null
  /** Position asked for and not reached yet. */
  let pendingSeek: number | null = null
  let lastOpenAt = -Infinity
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let seekTimer: ReturnType<typeof setTimeout> | undefined
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined
  let muteTimer: ReturnType<typeof setTimeout> | undefined
  /** Two openings sent together could be handled in the wrong order. */
  let lastOpening: Promise<unknown> = Promise.resolve()

  const isLive = () => content?.source.kind === 'live'
  const isEnding = (position: number) =>
    state.duration !== null && state.duration - position <= Math.max(30, state.duration * 0.05)

  // ── Openings ──────────────────────────────────────────────────────────────

  function open(source: PlayerSource) {
    void release(false)
    const startAt = source.kind === 'live' ? 0 : Math.max(0, source.startAt)
    content = {
      source: { ...source, startAt }, stream: null, ffmpeg: true, unsupported: false, exhaustive: false,
      tried: new Set(), method: null, works: false, audioCopyRefused: false,
      reconnections: 0, cutAt: null, firstFailure: null, streamDuration: null,
    }
    const { volume, muted, speed } = state
    Object.assign(state, initialState(), { volume, muted, speed, phase: 'opening', kind: source.kind, position: startAt })
    if (video) begin()
  }

  /** Zapping quickly through channels must not open them all. */
  function begin() {
    const wait = performance.now() - lastOpenAt < SETTLE_MS ? SETTLE_MS : 0
    lastOpenAt = performance.now()
    openTimer = setTimeout(prepare, wait)
  }

  async function prepare() {
    const mine = content
    if (!mine) return
    try {
      const [stream, ffmpeg] = await Promise.all([
        mine.source.resolve(),
        // Opening tells it as well, only later.
        bridge.ffmpegStatus().then((status) => status.available, () => true),
      ])
      if (mine !== content) return
      mine.stream = stream
      mine.ffmpeg = ffmpeg
      state.limited = !ffmpeg
      refreshDuration()
      startNext(state.position)
    } catch (error) {
      if (mine === content) fail(toFailure(error))
    }
  }

  function remainingMethods(exhaustive: boolean): Method[] {
    if (!content?.stream) return []
    const { source, stream, tried, ffmpeg, unsupported } = content
    return listMethods(source.kind, stream, { ffmpeg, unsupported, exhaustive }).filter((method) => !tried.has(methodKey(method)))
  }

  function startNext(position: number, failure?: PlayerFailure) {
    if (!content) return
    const [method] = remainingMethods(content.exhaustive)
    if (!method) return fail(content.firstFailure ?? failure ?? { code: 'unsupported' })
    content.tried.add(methodKey(method))
    content.method = method
    content.works = false
    void start(method, position)
  }

  async function start(method: Method, from: number) {
    if (!content?.stream || !video) return
    stopRun()
    const position = isLive() ? 0 : from
    const mine: Run = {
      method, startAt: position, sessionId: null, attached: false, shown: false, over: false,
      offset: isNative(method) ? 0 : position, offsetKnown: isNative(method) || position === 0, polls: 0, hls: null,
    }
    run = mine
    video.pause()
    if (state.started) video.muted = true
    // hls.js and FFmpeg number the tracks differently.
    if (isNative(method) || state.mode === 'hls') Object.assign(state, { audioTracks: [], audioTrack: null })
    if (method.mode !== 'hls') Object.assign(state, { subtitleTracks: [], subtitleTrack: null })
    Object.assign(state, { mode: method.mode, position, failure: null, soundOnly: false, canTryAnother: false })
    refreshPhase()
    mine.guard = setTimeout(() => void giveUp(mine, 'timeout'), method.mode === 'h264' ? FIRST_IMAGE_H264_MS : FIRST_IMAGE_MS)

    try {
      const opened = await openSession(mine)
      if (!opened) return
      if (method.mode === 'hls' && await attachPlaylist(mine, opened)) {
        if (mine !== run) return
      } else {
        if (mine !== run || !video) return
        mine.attached = true
        // Assigning `src` resets the speed to its default value.
        video.defaultPlaybackRate = effectiveSpeed()
        video.src = opened
      }
      playIfWanted()
      void poll(mine)
    } catch (error) {
      // The address is refused, or the application itself does not work: another method would not help.
      if (mine === run) fail(toFailure(error))
    }
  }

  /** null when something else was asked for in the meantime. */
  function openSession(mine: Run): Promise<string | null> {
    const opening = lastOpening.then(async () => {
      if (mine !== run || !content?.stream) return null
      const { bufferLevel, hardwareDecoding } = settings()
      const { stream, audioCopyRefused } = content
      const track = state.audioTrack
      const codec = track === null ? stream.audioCodec : state.audioTracks.find(({ id }) => id === track)?.codec
      const session = await bridge.openStream({
        url: mine.method.url,
        kind: content.source.kind,
        mode: mine.method.mode,
        startAt: mine.startAt,
        audioTrack: isNative(mine.method) ? null : track,
        copyAudio: !audioCopyRefused && isAac(codec),
        bufferMb: BUFFER_MB[bufferLevel],
        hardwareDecoding,
      })
      if (mine !== run) {
        // Closed while it was opening. Without effect if a newer session took its place.
        await bridge.closeStream(session.sessionId).catch(() => {})
        return null
      }
      mine.sessionId = session.sessionId
      return session.playUrl
    })
    lastOpening = opening.catch(() => {})
    return opening
  }

  /** false when hls.js cannot run: the video element then reads the playlist itself. */
  async function attachPlaylist(mine: Run, url: string): Promise<boolean> {
    if (!video) return false
    video.defaultPlaybackRate = effectiveSpeed()
    const live = isLive()
    const link = await attachHls(video, {
      url,
      startAt: live ? -1 : mine.startAt,
      bufferSec: HLS_BUFFER_S[settings().bufferLevel],
      onFailure: (code) => void giveUp(mine, code),
      onRecovered: playIfWanted,
      onAudioTracks: (tracks, selected) => { if (mine === run) Object.assign(state, { audioTracks: tracks, audioTrack: selected }) },
      onSubtitleTracks: (tracks, selected) => { if (mine === run) Object.assign(state, { subtitleTracks: tracks, subtitleTrack: selected }) },
    }, () => mine === run)
    if (mine !== run) {
      link?.destroy()
      return true
    }
    mine.hls = link
    mine.attached = link !== null
    return mine.attached
  }

  function stopRun() {
    clearTimeout(openTimer)
    clearTimeout(seekTimer)
    clearTimeout(reconnectTimer)
    clearTimeout(muteTimer)
    pendingSeek = null
    if (!run) return
    clearTimers(run)
    run.hls?.destroy()
    run = null
  }

  function clearTimers(mine: Run) {
    clearTimeout(mine.guard)
    clearTimeout(mine.poll)
    clearTimeout(mine.stall)
  }

  /** Frees the only connection many subscriptions allow. */
  async function release(empty: boolean) {
    const sessionId = run?.sessionId
    stopRun()
    if (video) {
      video.pause()
      if (empty) {
        video.removeAttribute('src')
        video.load()
      }
      applySound()
    }
    if (sessionId) await bridge.closeStream(sessionId).catch(() => {})
  }

  // ── Failures ──────────────────────────────────────────────────────────────

  function toFailure(error: unknown): PlayerFailure {
    if (!(error instanceof AppError)) return { code: 'unknown' }
    return { code: error.code, ...(error.status !== undefined ? { status: error.status } : {}) }
  }

  function fail(failure: PlayerFailure) {
    if (!content) return
    const position = pendingSeek ?? state.position
    void release(true)
    const withoutFfmpeg = !content.ffmpeg && (failure.code === 'unsupported' || failure.code === 'decode')
    Object.assign(state, {
      phase: 'failed',
      position,
      failure: withoutFfmpeg ? { code: 'ffmpeg_missing' } : failure,
      canTryAnother: remainingMethods(true).length > 0,
    })
  }

  function finish() {
    const position = state.duration ?? state.position
    void release(false)
    Object.assign(state, { phase: 'ended', position, paused: true })
  }

  async function readStatus(mine: Run): Promise<DesktopStreamStatus | null> {
    return mine.sessionId ? bridge.streamStatus(mine.sessionId).catch(() => null) : null
  }

  /** This opening is over. Decides between reconnecting, another method, the end and a failure. */
  async function giveUp(mine: Run, cause: FailureCode) {
    if (mine !== run || mine.over) return
    mine.over = true
    clearTimers(mine)
    const status = await readStatus(mine)
    if (mine !== run || !content) return
    if (status) readStream(mine, status)

    // Rust saw the answer of the provider, the video element only knows that it got nothing.
    const failure: PlayerFailure = status?.error ?? { code: cause }
    const { method } = mine
    const position = pendingSeek ?? state.position
    const refused = failure.code === 'http' && [401, 403, 404].includes(failure.status ?? 0)
    if (status?.error?.code === 'unsupported') content.unsupported = true
    if (cause === 'decode' || cause === 'unsupported') content.audioCopyRefused = true
    if (!method.guessed) content.firstFailure ??= failure
    if (failure.code === 'ffmpeg_missing') {
      content.ffmpeg = false
      content.firstFailure = null
      state.limited = true
      return startNext(position, failure)
    }
    if (method.guessed && refused) return startNext(position, failure)
    if (refused) return fail(failure)

    // Asked to start after the last image, FFmpeg succeeds without sending anything.
    const sentNothing = !mine.shown && !isLive() && mine.startAt > 0 && status?.phase === 'ended'
    const isPastTheEnd = content.cutAt !== null || isEnding(mine.startAt) || (content.works && state.duration === null)
    if (sentNothing && isPastTheEnd) return finish()
    // The provider sent nothing at all: asking it in another way would only make the user wait longer.
    const isSilent = !status || status.error !== null
      || (status.phase === 'opening' && status.durationSec === null && status.audioTracks.length === 0)
    if (!mine.shown && failure.code === 'timeout' && isSilent) return fail(failure)
    if (content.works && ['network', 'timeout', 'http'].includes(failure.code)) return reconnect(method, position, failure)
    startNext(position, failure)
  }

  function reconnect(method: Method, position: number, failure: PlayerFailure) {
    if (!content) return
    const delay = RECONNECT_DELAYS_MS[content.reconnections]
    if (delay === undefined) return fail(failure)
    content.reconnections += 1
    state.phase = 'buffering'
    reconnectTimer = setTimeout(() => void start(method, pendingSeek ?? position), delay)
  }

  // ── State of the stream ───────────────────────────────────────────────────

  async function poll(mine: Run) {
    clearTimeout(mine.poll)
    const status = await readStatus(mine)
    if (mine !== run || mine.over) return
    if (status) readStream(mine, status)
    // Chromium waits for ever on a connection that was cut: only Rust knows. Images already received are played first.
    const isWaiting = !mine.shown || state.phase === 'buffering'
    if (status?.error && isWaiting) return void giveUp(mine, status.error.code)
    if (mine.shown && isWaiting) return pollLater(mine, POLL_BUFFERING_MS)
    if (mine.shown) mine.polls += 1
    const isComplete = mine.shown && mine.offsetKnown
      && (isNative(mine.method) || content?.streamDuration != null || state.audioTracks.length > 0)
    if (!isComplete && mine.polls < MAX_PLAYING_POLLS) pollLater(mine, mine.shown ? POLL_PLAYING_MS : POLL_OPENING_MS)
  }

  function pollLater(mine: Run, delay: number) {
    clearTimeout(mine.poll)
    mine.poll = setTimeout(() => void poll(mine), delay)
  }

  function readStream(mine: Run, status: DesktopStreamStatus) {
    if (isNative(mine.method) || !content) return
    if (status.durationSec !== null) content.streamDuration = status.durationSec
    if (status.audioTracks.length > 0) {
      state.audioTracks = status.audioTracks.map(({ index, ...track }) => ({ id: index, ...track }))
    }
    if (status.startOffsetSec !== null && !mine.offsetKnown) {
      mine.offset = status.startOffsetSec
      mine.offsetKnown = true
      refreshPosition()
    }
    refreshDuration()
  }

  function refreshDuration() {
    if (!content || isLive()) return
    // When FFmpeg converts, the element only knows the length of what it has received.
    const own = run?.attached && isNative(run.method) && video && Number.isFinite(video.duration) && video.duration > 0
      ? video.duration : null
    const duration = content.streamDuration ?? own ?? content.stream?.duration ?? null
    state.duration = duration
    state.seekable = duration !== null
  }

  function refreshPosition() {
    if (!run?.attached || run.over || !run.shown || !video || pendingSeek !== null) return
    state.position = run.offset + video.currentTime
    if (!content || state.position - run.startAt < STABLE_S) return
    content.reconnections = 0
    content.cutAt = null
  }

  function refreshPhase() {
    if (!run) return
    clearTimeout(run.stall)
    if (!run.shown) state.phase = state.started ? 'buffering' : 'opening'
    else if (state.paused) state.phase = 'paused'
    else if (!video || video.seeking || video.readyState < 3) {
      state.phase = 'buffering'
      watchStall()
      pollLater(run, POLL_BUFFERING_MS)
    } else state.phase = 'playing'
  }

  function watchStall() {
    const mine = run
    if (!mine?.shown || mine.over || state.phase !== 'buffering') return
    clearTimeout(mine.stall)
    mine.stall = setTimeout(() => void giveUp(mine, 'network'), STALL_MS)
  }

  // ── Video element ─────────────────────────────────────────────────────────

  function attach(element: HTMLVideoElement) {
    video = element
    // Without it, amplified sound would be silent.
    element.crossOrigin = 'anonymous'
    element.preload = 'auto'
    applySound()
    const on = (type: keyof HTMLMediaElementEventMap, handle: (mine: Run) => void) =>
      element.addEventListener(type, () => { if (run?.attached && !run.over) handle(run) }, { signal: listeners.signal })

    on('loadedmetadata', onMetadata)
    on('durationchange', refreshDuration)
    on('loadeddata', onFirstImage)
    on('timeupdate', refreshPosition)
    on('progress', watchStall)
    on('ended', (mine) => void onEnded(mine))
    on('error', onError)
    for (const type of ['playing', 'waiting', 'canplay', 'seeking', 'seeked'] as const) on(type, refreshPhase)
    // Picture-in-picture and the media keys act on the element directly.
    on('play', () => setPaused(element.paused))
    on('pause', (mine) => { if (mine.shown && !element.ended) setPaused(element.paused) })
    if (content && !content.stream) begin()
  }

  function setPaused(paused: boolean) {
    state.paused = paused
    refreshPhase()
  }

  function onMetadata(mine: Run) {
    if (!video) return
    refreshDuration()
    if (mine.hls || !isNative(mine.method) || isLive() || mine.startAt === 0) return
    // A server without byte ranges cannot jump. FFmpeg can, by reading everything before.
    if (holds(video.seekable, mine.startAt)) video.currentTime = mine.startAt
    else void giveUp(mine, 'unsupported')
  }

  function onFirstImage(mine: Run) {
    if (mine.shown || !content || !video) return
    // Chromium plays the sound of a file whose image it cannot decode, and says nothing.
    const soundOnly = video.videoWidth === 0
    if (soundOnly && remainingMethods(false).some(({ mode }) => mode === 'h264')) return void giveUp(mine, 'decode')
    mine.shown = true
    clearTimeout(mine.guard)
    content.works = true
    content.firstFailure = null
    if (video.muted !== state.muted) muteTimer = setTimeout(applySound, SEEK_MUTE_MS)
    // Before `started`: whoever reacts to it reads a right position.
    refreshPosition()
    if (soundOnly) Object.assign(state, { soundOnly, canTryAnother: remainingMethods(true).length > 0 })
    state.started = true
    refreshPhase()
    void poll(mine)
  }

  async function onEnded(mine: Run) {
    if (isLive()) return giveUp(mine, 'network')
    if (state.duration === null && !(await readStatus(mine))?.error) return mine === run ? finish() : undefined
    if (mine !== run || !content) return
    const { position } = state
    // Cut twice at the same place: there is nothing more to read.
    const isStuck = content.cutAt !== null && position - content.cutAt < 5
    if (state.duration !== null && (isEnding(position) || isStuck)) return finish()
    content.cutAt = position
    await giveUp(mine, 'network')
  }

  function onError(mine: Run) {
    const code = MEDIA_ERRORS[video?.error?.code ?? 0]
    if (!code) return
    if (mine.hls) mine.hls.recoverMedia()
    else void giveUp(mine, code)
  }

  function playIfWanted() {
    if (!video || !run?.attached || state.paused) return
    const mine = run
    video.play().catch((error: unknown) => {
      // Refused by the browser until the user clicks somewhere.
      if (mine === run && error instanceof DOMException && error.name === 'NotAllowedError') setPaused(true)
    })
  }

  // ── Commands ──────────────────────────────────────────────────────────────

  function play() {
    if (!content || state.phase === 'failed' || state.phase === 'idle') return
    state.paused = false
    if (state.phase === 'ended') return restart(0)
    if (run?.attached) {
      playIfWanted()
      refreshPhase()
    } else if (!run && state.phase === 'paused') restart(state.position)
  }

  function pause() {
    if (!content || state.phase === 'failed' || state.phase === 'idle' || state.phase === 'ended') return
    state.paused = true
    if (run?.attached) video?.pause()
    refreshPhase()
  }

  function toggle() {
    if (state.paused) play()
    else pause()
  }

  /** Opens again with what already worked. */
  function restart(position: number) {
    if (!content?.method) return
    content.reconnections = 0
    content.cutAt = null
    void start(content.method, position)
  }

  function seekTo(position: number) {
    if (!content?.method || isLive() || state.phase === 'failed') return
    const last = state.duration === null ? Infinity : Math.max(0, state.duration - 1)
    pendingSeek = Math.min(Math.max(0, position), last)
    state.position = pendingSeek
    clearTimeout(seekTimer)
    seekTimer = setTimeout(applySeek, SETTLE_MS)
  }

  function applySeek() {
    const target = pendingSeek
    if (target === null || !content?.method || !video) return
    if (state.phase === 'ended') state.paused = false
    if (!run?.attached || run.over || !run.shown) return restart(target)

    const isInside = isNative(run.method) ? holds(video.seekable, target) : holds(video.buffered, target - run.offset)
    if (isInside) {
      pendingSeek = null
      video.currentTime = target - run.offset
      refreshPhase()
    } else if (!isNative(run.method)) {
      restart(target)
    } else if (remainingMethods(content.exhaustive).length > 0) {
      startNext(target)
    } else {
      pendingSeek = null
      refreshPosition()
    }
  }

  function applySound() {
    if (!video) return
    video.volume = state.volume
    video.muted = state.muted
  }

  /** A channel cannot be played faster than it arrives. */
  function effectiveSpeed(): number {
    return isLive() ? 1 : state.speed
  }

  function close() {
    content = null
    void release(true)
    const { volume, muted, speed } = state
    Object.assign(state, initialState(), { volume, muted, speed })
  }

  return {
    state,
    attach,
    open,
    toggle,
    play,
    pause,
    seekTo,
    seekBy: (seconds) => seekTo(state.position + seconds),
    setVolume(volume) {
      state.volume = Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100
      if (state.volume > 0) state.muted = false
      applySound()
    },
    setMuted(muted) {
      state.muted = muted
      applySound()
    },
    setSpeed(speed) {
      state.speed = speed
      if (!video) return
      video.defaultPlaybackRate = effectiveSpeed()
      video.playbackRate = effectiveSpeed()
    },
    selectAudioTrack(id) {
      if (id === state.audioTrack || !content?.method) return
      if (run?.hls) {
        if (id !== null) run.hls.setAudioTrack(id)
        return
      }
      if (isNative(content.method)) return
      state.audioTrack = id
      restart(state.position)
    },
    selectSubtitleTrack(id) {
      run?.hls?.setSubtitleTrack(id)
    },
    retry() {
      if (content) open({ ...content.source, startAt: state.position })
    },
    tryAnother() {
      if (!content || !state.canTryAnother) return
      content.exhaustive = true
      content.reconnections = 0
      startNext(state.position)
    },
    async suspend() {
      if (!content || state.phase === 'idle') return
      const { phase, position } = state
      await release(false)
      if (phase !== 'failed' && phase !== 'ended') Object.assign(state, { phase: 'paused', paused: true, position })
    },
    close,
    dispose() {
      close()
      listeners.abort()
      video = null
    },
  }
}
