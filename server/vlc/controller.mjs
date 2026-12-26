// @ts-check
// Drives a VLC of our own through its HTTP interface, and follows its position.

import { spawn as spawnProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appError } from '../errors.mjs'
import { createVlcHttpClient } from './http-client.mjs'
import { locateVlc } from './locate.mjs'
import { Playback } from './playback.mjs'
import { createPlaylistStore } from './playlist.mjs'

/** @import { EventEmitter } from 'node:events' */
/** @import { SpawnOptions } from 'node:child_process' */
/** @import { AddressInfo } from 'node:net' */
/** @import { VlcRemote } from '../../src/contracts/platform' */

const POLL_MS = 2_000
const OPENING_POLL_MS = 500
/** VLC applies a command a moment after accepting it. */
const SETTLE_MS = 1_000
/** An open VLC that takes longer to accept a new playlist is replaced. */
const REUSE_LIMIT_MS = 2_000
/** A VLC that was just started gets this long before its HTTP interface is given up on. */
const STARTUP_LIMIT_MS = 8_000
const RETRY_MS = 100

/** @typedef {EventEmitter & { unref(): void, kill(): boolean }} VlcProcess */
/** @typedef {Pick<VlcRemote, 'check' | 'play' | 'status' | 'command'> & { dispose(): void }} VlcController */

/**
 * @typedef {object} Instance
 * @property {VlcProcess} child
 * @property {ReturnType<typeof createVlcHttpClient>} http
 * @property {boolean} hardwareDecoding
 * @property {number} launchedAt
 * @property {boolean} ready The HTTP interface answered at least once.
 * @property {boolean} exited
 */

/** @returns {Promise<number>} */
async function findFreePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const { port } = /** @type {AddressInfo} */ (probe.address())
  probe.close()
  await once(probe, 'close')
  return port
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * @param {object} [options]
 * @param {(command: string, args: string[], options: SpawnOptions) => VlcProcess} [options.spawn]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {() => Promise<{ path: string, version: string | null } | null>} [options.locate]
 * @param {string} [options.tempRoot] Parent of the folder that holds the playlist files.
 * @returns {VlcController}
 */
export function createVlcController({
  spawn = spawnProcess,
  fetch = globalThis.fetch,
  locate = locateVlc,
  tempRoot,
} = {}) {
  const playlists = createPlaylistStore({ root: tempRoot })
  /** @type {Instance | null} */
  let instance = null
  /** @type {Playback | null} */
  let playback = null
  /** @type {NodeJS.Timeout | undefined} */
  let pollTimer
  // Bumped by every order: a reading started before it describes the past.
  let epoch = 0
  /** @type {Promise<unknown>} */
  let lastOrder = Promise.resolve()

  function suspendPolling() {
    epoch += 1
    clearTimeout(pollTimer)
  }

  /** @param {number} [delay] */
  function schedulePolling(delay) {
    clearTimeout(pollTimer)
    if (!instance || !playback) return
    pollTimer = setTimeout(poll, delay ?? (playback.phase === 'opening' ? OPENING_POLL_MS : POLL_MS))
    // Following VLC must not keep a stopped server alive.
    pollTimer.unref()
  }

  async function poll() {
    const startedIn = epoch
    if (await refresh(() => startedIn === epoch)) schedulePolling()
  }

  /**
   * @param {() => boolean} [isCurrent]
   * @returns {Promise<boolean>} false when the reading was dropped.
   */
  async function refresh(isCurrent = () => true) {
    if (!instance || !playback) return false
    const { http } = instance
    const reading = await http.read()
    if (!instance || !playback || !isCurrent()) return false
    if (reading) instance.ready = true
    const target = playback.observe(reading, Date.now())
    if (target !== null) {
      // Tried once. Without it, playback simply goes on from where VLC is.
      await http.command('seek', { val: String(target) }).catch(() => {})
      return isCurrent()
    }
    return true
  }

  /**
   * One order at a time: a second click waits for the first one, and finds VLC open.
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  function enqueue(task) {
    const result = lastOrder.then(async () => {
      suspendPolling()
      try {
        return await task()
      } finally {
        schedulePolling(playback?.phase === 'opening' ? undefined : SETTLE_MS)
      }
    })
    lastOrder = result.catch(() => {})
    return result
  }

  /** Only ever closes the VLC started here, never one the user opened. */
  function closeInstance() {
    const closing = instance
    instance = null
    playback?.processExited()
    closing?.child.kill()
  }

  /** @param {string} file @param {boolean} hardwareDecoding @returns {Promise<Instance>} */
  async function launch(file, hardwareDecoding) {
    const location = await locate()
    if (!location) throw appError('vlc_not_found')
    // Providers often allow a single connection: the old video must not keep playing.
    closeInstance()

    const port = await findFreePort()
    const password = randomBytes(16).toString('hex')
    const args = [
      '--no-one-instance',
      // The user may have left them on in VLC. For this VLC only: their settings do not change.
      '--no-repeat',
      '--no-loop',
      '--no-random',
      '--extraintf=http',
      '--http-host=127.0.0.1',
      `--http-port=${port}`,
      `--http-password=${password}`,
      ...(hardwareDecoding ? [] : ['--avcodec-hw=none']),
      file,
    ]
    /** @type {VlcProcess} */
    let child
    try {
      // Detached: VLC stays open when the server stops. Its own folder as working
      // directory: Windows would otherwise lock ours until VLC closes.
      child = spawn(location.path, args, { detached: true, stdio: 'ignore', windowsHide: false, cwd: dirname(location.path) })
      await once(child, 'spawn')
    } catch (error) {
      const missing = /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT'
      throw appError(missing ? 'vlc_not_found' : 'vlc_failed')
    }
    child.unref()

    /** @type {Instance} */
    const launched = {
      child,
      http: createVlcHttpClient({ fetch, port, password }),
      hardwareDecoding,
      launchedAt: Date.now(),
      ready: false,
      exited: false,
    }
    // A signal that cannot be delivered would otherwise crash the server.
    child.on('error', () => {})
    child.on('exit', () => {
      launched.exited = true
      if (instance !== launched) return
      suspendPolling()
      instance = null
      playback?.processExited()
    })
    return launched
  }

  /** @param {Instance} open @param {string} file @param {number} deadline */
  async function reuse(open, file, deadline) {
    while (!open.exited && Date.now() < deadline) {
      try {
        await open.http.command('pl_empty', {}, deadline - Date.now())
        await open.http.command('in_play', { input: pathToFileURL(file).href }, Math.max(1, deadline - Date.now()))
        open.ready = true
        return true
      } catch {
        await sleep(RETRY_MS)
      }
    }
    return false
  }

  /** @param {string} name @param {Record<string, string>} [params] */
  async function send(name, params) {
    try {
      if (!instance) throw new Error('VLC is closed')
      await instance.http.command(name, params)
    } catch {
      throw appError('vlc_failed')
    }
  }

  return {
    async check() {
      const location = await locate()
      return { installed: location !== null, version: location?.version ?? null }
    },

    play(request) {
      return enqueue(async () => {
        if (request.queue.length === 0) throw appError('vlc_failed')
        const { hardwareDecoding } = request.options
        let deadline = Date.now() + REUSE_LIMIT_MS
        if (instance && !instance.ready) deadline = Math.max(deadline, instance.launchedAt + STARTUP_LIMIT_MS)

        await refresh()
        const previous = playback?.snapshot() ?? null
        const file = await playlists.write(request)
        const open = instance
        // Decoding is a launch option: VLC cannot change it for a single video.
        const reused = open !== null && open.hardwareDecoding === hardwareDecoding && await reuse(open, file, deadline)
        const current = reused ? open : await launch(file, hardwareDecoding)

        playback = new Playback(request, randomUUID(), Date.now())
        instance = current.exited ? null : current
        if (current.exited) playback.processExited()
        return { session: playback.snapshot(), previous }
      })
    },

    async status() {
      return playback?.snapshot() ?? null
    },

    command(command) {
      return enqueue(async () => {
        if (!playback) return null
        await refresh()
        if (!playback.active) return playback.snapshot()
        switch (command.type) {
          case 'toggle':
            if (playback.phase !== 'opening') {
              await send('pl_pause')
              playback.toggle()
            }
            break
          case 'stop':
            await send('pl_stop').catch(closeInstance)
            playback.stop()
            break
          case 'next':
            if (playback.hasNext) {
              await send('pl_next')
              playback.next(Date.now())
            }
            break
          case 'seek':
            if (playback.canSeek) {
              const position = playback.clamp(command.position)
              await send('seek', { val: String(position) })
              playback.seek(position, Date.now())
            }
            break
        }
        return playback.snapshot()
      })
    },

    dispose() {
      suspendPolling()
      instance = null
      playback = null
      playlists.dispose()
    },
  }
}
