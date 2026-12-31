// @ts-check
// In-memory VLC for tests. Never starts a process.
//
//   const vlc = createSimulatedVlc({ mode: 'ok', durationSec: 2700, speed: 1 })
//   vlc.advance(600)          moves playback 10 minutes forward, chaining the queue
//   vlc.setMode('missing')    changes the outcome of the next calls
//   vlc.closeWindow()         the user closes the VLC window
//
// Time is computed from the clock on each call, without any timer: it works
// with fake timers, and playback goes on while nobody polls it.

/** @import { VlcCheck, VlcCommand, VlcPlayRequest, VlcPosition, VlcQueueItem, VlcSession } from '../../src/contracts/vlc' */
/** @import { VlcRemote } from '../../src/contracts/platform' */

/**
 * - ok            VLC opens and plays
 * - missing       VLC is not installed: check() says so, play() rejects with `vlc_not_found`
 * - launch-fails  play() rejects with `vlc_failed`
 * - stream-fails  VLC opens, but the stream never starts: the session ends up `failed`
 * - untracked     VLC plays, but its position cannot be read (`tracked: false`)
 * @typedef {'ok' | 'missing' | 'launch-fails' | 'stream-fails' | 'untracked'} SimulatedVlcMode
 */

/** @type {readonly SimulatedVlcMode[]} */
export const VLC_MODES = ['ok', 'missing', 'launch-fails', 'stream-fails', 'untracked']

/**
 * @typedef {object} SimulatedVlcOptions
 * @property {SimulatedVlcMode} [mode]
 * @property {number | ((item: VlcQueueItem) => number)} [durationSec] Length of each film or episode. Default: 45 minutes.
 * @property {number} [openingMs] Time spent in the `opening` phase. Default: 1 second.
 * @property {number} [speed] 60 plays one minute per real second. Default: 1.
 * @property {() => number} [now] Clock in milliseconds. Default: Date.now.
 * @property {(code: 'vlc_not_found' | 'vlc_failed') => Error} [createError] Lets a store test reject with an AppError.
 */

const noUpdate = async () => { throw new Error('No update in tests') }

/** @param {SimulatedVlcOptions} [options] */
export function createSimulatedVlc({
  mode = 'ok',
  durationSec = 45 * 60,
  openingMs = 1000,
  speed = 1,
  now = Date.now,
  createError = (code) => Object.assign(new Error(code), { code }),
} = {}) {
  let skippedMs = 0
  let sessionCount = 0
  /** @type {VlcPlayRequest[]} */
  const requests = []

  /**
   * @typedef {object} Playback
   * @property {VlcPlayRequest} request
   * @property {string} id
   * @property {number} index
   * @property {VlcSession['phase']} phase
   * @property {number} position
   * @property {number} openingLeftMs
   * @property {boolean} failing
   * @property {boolean} tracked
   * @property {Map<string, VlcPosition>} positions
   * @property {number} syncedAt
   */
  /** @type {Playback | null} */
  let playback = null

  const clock = () => now() + skippedMs

  /** @param {Playback} current */
  function durationOf(current) {
    if (current.request.kind === 'live') return 0
    const item = current.request.queue[current.index]
    return typeof durationSec === 'function' ? durationSec(item) : durationSec
  }

  /** @param {Playback} current @param {number} updatedAt */
  function remember(current, updatedAt) {
    const { key } = current.request.queue[current.index]
    current.positions.set(key, { key, position: current.position, duration: durationOf(current), updatedAt })
  }

  /** @param {Playback} current */
  function hasNext(current) {
    return current.index < current.request.queue.length - 1
  }

  /** Brings the session up to date with the clock. */
  function sync() {
    if (!playback) return
    const at = clock()
    let elapsedMs = Math.max(0, at - playback.syncedAt)
    playback.syncedAt = at

    if (playback.phase === 'opening') {
      const spent = Math.min(elapsedMs, playback.openingLeftMs)
      playback.openingLeftMs -= spent
      elapsedMs -= spent
      if (playback.openingLeftMs === 0) playback.phase = playback.failing ? 'failed' : 'playing'
    }
    if (playback.phase !== 'playing') return

    let seconds = (elapsedMs / 1000) * speed
    while (playback.phase === 'playing') {
      const duration = durationOf(playback)
      const left = duration > 0 ? duration - playback.position : Infinity
      if (seconds < left) {
        playback.position += seconds
        remember(playback, at)
        return
      }
      playback.position = duration
      remember(playback, at)
      seconds -= left
      if (hasNext(playback)) {
        playback.index += 1
        playback.position = 0
      } else {
        playback.phase = 'ended'
      }
    }
  }

  /** @returns {VlcSession | null} */
  function snapshot() {
    sync()
    if (!playback) return null
    const { request, tracked } = playback
    return {
      id: playback.id,
      scope: request.scope,
      kind: request.kind,
      phase: playback.phase,
      tracked,
      currentKey: request.queue[playback.index].key,
      position: tracked ? playback.position : 0,
      duration: tracked ? durationOf(playback) : 0,
      hasNext: hasNext(playback),
      positions: tracked ? [...playback.positions.values()].map((entry) => ({ ...entry })) : [],
      updatedAt: playback.syncedAt,
    }
  }

  function isActive() {
    return playback !== null && ['opening', 'playing', 'paused'].includes(playback.phase)
  }

  function closeWindow() {
    sync()
    if (playback && isActive()) playback.phase = 'closed'
  }

  /** @type {VlcRemote} */
  const remote = {
    /** @returns {Promise<VlcCheck>} */
    async check() {
      return mode === 'missing' ? { installed: false, version: null } : { installed: true, version: '3.0.24' }
    },

    async play(request) {
      requests.push(structuredClone(request))
      if (mode === 'missing') throw createError('vlc_not_found')
      if (mode === 'launch-fails' || request.queue.length === 0) throw createError('vlc_failed')

      const previous = snapshot()
      playback = {
        request: structuredClone(request),
        id: `simulated-${++sessionCount}`,
        index: 0,
        phase: 'opening',
        position: 0,
        openingLeftMs: openingMs,
        failing: mode === 'stream-fails',
        tracked: mode !== 'untracked',
        positions: new Map(),
        syncedAt: clock(),
      }
      playback.position = Math.min(request.startAt, durationOf(playback))
      return { session: /** @type {VlcSession} */ (snapshot()), previous }
    },

    async status() {
      return snapshot()
    },

    /** @param {VlcCommand} command Returns null when there is no session. */
    async command(command) {
      sync()
      if (playback && isActive()) {
        switch (command.type) {
          case 'toggle':
            if (playback.phase === 'playing') playback.phase = 'paused'
            else if (playback.phase === 'paused') playback.phase = 'playing'
            break
          case 'stop':
            playback.phase = 'closed'
            break
          case 'next':
            if (hasNext(playback)) {
              playback.index += 1
              playback.position = 0
              playback.phase = 'opening'
              playback.openingLeftMs = openingMs
            }
            break
          case 'seek':
            if (playback.request.kind === 'vod') {
              playback.position = Math.max(0, Math.min(command.position, durationOf(playback)))
              remember(playback, clock())
            }
            break
        }
      }
      return snapshot()
    },

    async serverInfo() {
      return { version: '0.0.0-test', latestVersion: null, releaseUrl: null, canUpdate: false }
    },

    startUpdate: noUpdate,
    updateStatus: noUpdate,
    cancelUpdate: noUpdate,

    /** VLC stays open when the local server stops. */
    async quitServer() {},
  }

  return {
    ...remote,
    dispose() {
      playback = null
    },
    /** Every play() request received, oldest first, failed ones included. */
    requests,
    /** @param {number} seconds Clock time to skip. Playback moves by that much, times `speed`. */
    advance(seconds) {
      skippedMs += seconds * 1000
      sync()
    },
    /** Affects the next calls; a session already open keeps its own outcome. @param {SimulatedVlcMode} next */
    setMode(next) {
      mode = next
    },
    closeWindow,
  }
}

/** @typedef {ReturnType<typeof createSimulatedVlc>} SimulatedVlc */
