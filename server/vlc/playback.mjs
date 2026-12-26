// @ts-check
// State of one play request, deduced from what VLC reports. No input/output here.
//
// VLC answers the same thing (stopped, time 0, length 0) at the end of a video,
// after a stop and for a dead stream. The state is therefore deduced from what
// came before, and that zero never replaces a known position.

import { toVlcUrl } from './playlist.mjs'

/** @import { VlcPlayRequest, VlcPosition, VlcSession } from '../../src/contracts/vlc' */
/** @import { VlcReading } from './http-client.mjs' */

/** Nothing moved for that long after opening: the stream is dead. */
const OPENING_LIMIT_MS = 20_000
/** VLC silent for that long: it plays, but its position cannot be read. */
const SILENCE_LIMIT_MS = 8_000
/** VLC is also "stopped" for an instant between two entries. */
const STOP_CONFIRMATION_MS = 1_500
/** Last position seen that close to the duration: the video was played to its end. Covers a polling gap at speed ×4. */
const END_MARGIN_S = 10
const START_CHECK_MS = 5_000
const START_TOLERANCE_S = 30
/** Time left to VLC to apply the corrective seek on a slow server. */
const SEEK_SETTLE_MS = 10_000

/** @param {{ position: number, duration: number }} entry */
const isNearEnd = ({ position, duration }) => duration > 0 && duration - position <= END_MARGIN_S

export class Playback {
  /** @type {VlcSession['phase']} */
  phase = 'opening'
  tracked = true
  position = 0
  duration = 0
  index = 0
  /** @type {Map<string, VlcPosition>} */
  #positions = new Map()
  /** @type {VlcPlayRequest} */
  #request
  /** @type {string[]} Addresses as VLC reports them. */
  #uris
  #id
  #updatedAt
  #lastAnswerAt
  #openedAt
  /** Last time read for the current entry. Playback has started once it grows. @type {number | null} */
  #lastTime = 0
  /** VLC gave a position or a duration for the current entry. */
  #hasData = false
  /** Start position not reached yet. @type {number | null} */
  #startTarget = null
  #startedAt = 0
  /** @type {number | null} */
  #startSeekAt = null
  /** @type {number | null} */
  #haltedSince = null
  /** VLC was seen halted since the session closed: if it plays again, the user resumed. */
  #canResume = false

  /** @param {VlcPlayRequest} request @param {string} id @param {number} now */
  constructor(request, id, now) {
    this.#request = request
    this.#uris = request.queue.map((item) => toVlcUrl(item.url))
    this.#id = id
    this.#updatedAt = this.#lastAnswerAt = this.#openedAt = now
    if (request.kind === 'vod' && request.startAt >= 1) this.#expectStart(Math.floor(request.startAt))
  }

  get active() {
    return this.phase === 'opening' || this.phase === 'playing' || this.phase === 'paused'
  }

  get hasNext() {
    return this.index < this.#request.queue.length - 1
  }

  get canSeek() {
    return this.#request.kind === 'vod'
  }

  /** @returns {VlcSession} */
  snapshot() {
    return {
      id: this.#id,
      scope: this.#request.scope,
      kind: this.#request.kind,
      phase: this.phase,
      tracked: this.tracked,
      currentKey: this.#request.queue[this.index].key,
      position: this.position,
      duration: this.duration,
      hasNext: this.hasNext,
      positions: [...this.#positions.values()].map((entry) => ({ ...entry })),
      updatedAt: this.#updatedAt,
    }
  }

  /**
   * @param {VlcReading | 'changing' | null} reading
   * @param {number} now
   * @returns {number | null} Position VLC must be sent to, when it ignored the requested start.
   */
  observe(reading, now) {
    if (reading === null) {
      this.#observeSilence(now)
      return null
    }
    this.#lastAnswerAt = this.#updatedAt = now
    if (!this.tracked) {
      this.tracked = true
      if (this.active && !this.#hasData) this.#open(now)
    }
    if (reading === 'changing') return null

    const index = this.#findIndex(reading.uri)
    const halted = index < 0 || (reading.state !== 'playing' && reading.state !== 'paused')
    if (!this.active) {
      if (halted) {
        this.#canResume = true
        this.#lastTime = null
        return null
      }
      if (!this.#canResume) return null
    }
    if (index >= 0 && index !== this.index && (this.active || !halted)) this.#enter(index, now)

    if (halted) this.#observeHalt(index, now)
    else {
      this.#haltedSince = null
      return this.#observeTime(reading, now)
    }
    return null
  }

  /** The VLC process is gone. */
  processExited() {
    if (!this.active) return
    if (this.#haltedSince !== null) this.#conclude()
    else this.phase = this.phase === 'opening' && this.#positions.size === 0 ? 'failed' : 'closed'
  }

  // The methods below apply a command VLC accepted, without waiting for the next reading.

  toggle() {
    if (this.phase === 'playing') this.phase = 'paused'
    else if (this.phase === 'paused') this.phase = 'playing'
  }

  stop() {
    this.phase = 'closed'
    this.#canResume = false
  }

  /** @param {number} now */
  next(now) {
    this.#enter(this.index + 1, now)
  }

  /** @param {number} position @returns {number} Position within the video, in whole seconds. */
  clamp(position) {
    return Math.floor(Math.max(0, this.duration > 0 ? Math.min(position, this.duration) : position))
  }

  /** @param {number} position @param {number} now */
  seek(position, now) {
    this.position = position
    // While opening, VLC may drop the command: check it like a start position.
    if (this.phase === 'opening') this.#expectStart(position)
    else this.#startTarget = null
    this.#remember(now)
  }

  /** @param {string | null} uri The queue may hold the same address twice: prefer going forward. */
  #findIndex(uri) {
    if (uri === null) return -1
    const ahead = this.#uris.indexOf(uri, this.index)
    return ahead >= 0 ? ahead : this.#uris.indexOf(uri)
  }

  /** @param {number} position */
  #expectStart(position) {
    this.position = position
    this.#startTarget = position
    this.#startSeekAt = null
    this.#lastTime = null
  }

  /** @param {number} now */
  #open(now) {
    this.phase = 'opening'
    this.#openedAt = now
  }

  /** @param {number} index @param {number} now */
  #enter(index, now) {
    if (this.#isNearEnd()) this.#finish(now)
    this.index = index
    this.position = 0
    this.duration = 0
    this.#lastTime = 0
    this.#hasData = false
    this.#startTarget = null
    this.#haltedSince = null
    this.#open(now)
  }

  #isNearEnd() {
    return this.#hasData && isNearEnd(this)
  }

  /** The current entry was already played to its end. */
  #wasFinished() {
    const known = this.#positions.get(this.#request.queue[this.index].key)
    return known !== undefined && isNearEnd(known)
  }

  /** @param {number} now */
  #finish(now) {
    this.position = this.duration
    this.#remember(now)
  }

  /** @param {number} now */
  #remember(now) {
    const { key } = this.#request.queue[this.index]
    this.#updatedAt = now
    this.#positions.set(key, { key, position: this.position, duration: this.duration, updatedAt: now })
  }

  /** @param {number} now */
  #observeSilence(now) {
    if (!this.active || !this.tracked || now - this.#lastAnswerAt < SILENCE_LIMIT_MS) return
    this.tracked = false
    this.#updatedAt = now
    if (this.phase === 'opening') this.phase = 'playing'
    if (!this.#hasData) this.position = 0
  }

  /** @param {number} index @param {number} now */
  #observeHalt(index, now) {
    // VLC has not loaded the playlist file yet.
    if (index < 0 && this.phase === 'opening') return this.#checkOpening(now)
    this.#haltedSince ??= now
    if (now - this.#haltedSince >= STOP_CONFIRMATION_MS) this.#conclude()
  }

  #conclude() {
    if (this.#isNearEnd()) {
      this.#finish(this.#updatedAt)
      this.phase = this.hasNext ? 'closed' : 'ended'
    } else {
      this.phase = this.#hasData ? 'closed' : 'failed'
    }
    this.#haltedSince = null
    this.#lastTime = null
    this.#canResume = true
  }

  /** @param {number} now */
  #checkOpening(now) {
    if (now - this.#openedAt < OPENING_LIMIT_MS) return
    this.phase = 'failed'
    this.#canResume = true
  }

  /** @param {VlcReading} reading @param {number} now @returns {number | null} */
  #observeTime({ state, time, length, repeats }, now) {
    if (length > 0) this.duration = length
    if (length > 0 || time > 0) this.#hasData = true

    if (this.phase !== 'playing' && this.phase !== 'paused') {
      const moving = time > 0 && this.#lastTime !== null && time > this.#lastTime
      if (time > 0) this.#lastTime = time
      if (!moving && !(state === 'paused' && time > 0)) {
        if (this.phase === 'opening' && state !== 'paused') this.#checkOpening(now)
        return null
      }
      this.#startedAt = now
    }
    this.phase = state === 'paused' ? 'paused' : 'playing'
    if (time === 0) return null

    if (this.#startTarget !== null && time < this.#startTarget - START_TOLERANCE_S) {
      if (this.#startSeekAt === null) {
        if (now - this.#startedAt < START_CHECK_MS) return null
        this.#startSeekAt = now
        return this.#startTarget
      }
      if (now - this.#startSeekAt < SEEK_SETTLE_MS) return null
    }
    this.#startTarget = null
    this.position = time
    // Another turn asked for in VLC does not make a finished video unfinished.
    if (!repeats || !this.#wasFinished()) this.#remember(now)
    return null
  }
}
