// @ts-check
// The playlist file handed to VLC. It holds the stream addresses, hence the
// password of the account: it lives in a private folder and does not stay there.

import { randomBytes } from 'node:crypto'
import { rmSync } from 'node:fs'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** @import { VlcPlayRequest } from '../../src/contracts/vlc' */

const FILE_LIFETIME_MS = 30_000
const FOLDER_PREFIX = 'zkplayer-web-'
/** Fixed folder of versions 1.x, which left their files behind. */
const LEGACY_FOLDER = 'zkplayer-web'

/**
 * VLC rewrites an address that holds characters forbidden in a URL, then reports
 * the rewritten one. Encoding them first keeps both sides equal.
 * @param {string} url
 */
export function toVlcUrl(url) {
  return url
    .replace(/%(?![0-9a-f]{2})/gi, '%25')
    .replace(/[^\w\-.~!$&'()*+,;=/?#[\]@:%]+/g, (text) => encodeURIComponent(text))
}

/**
 * VLC splits `#EXTINF` titles on " - " and on commas to guess an artist.
 * @param {string} title
 */
function toVlcTitle(title) {
  return title
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(/ - /g, ' – ')
    .replace(/,/g, '\u201a')
    .trim()
}

/** @param {VlcPlayRequest} request */
export function formatPlaylist({ kind, queue, startAt, options }) {
  const lines = ['#EXTM3U']
  queue.forEach((item, index) => {
    lines.push(`#EXTINF:-1,${toVlcTitle(item.title)}`)
    if (index === 0 && kind === 'vod' && startAt >= 1) lines.push(`#EXTVLCOPT:start-time=${Math.floor(startAt)}`)
    lines.push(`#EXTVLCOPT:network-caching=${Math.floor(options.networkCachingMs)}`, toVlcUrl(item.url))
  })
  return `${lines.join('\n')}\n`
}

/** @param {{ root?: string }} [options] */
export function createPlaylistStore({ root = tmpdir() } = {}) {
  /** @type {string | null} */
  let folder = null
  /** @type {Set<NodeJS.Timeout>} */
  const timers = new Set()

  /** @param {string} file */
  function removeLater(file) {
    const timer = setTimeout(() => {
      timers.delete(timer)
      try {
        rmSync(file, { force: true })
      } catch {
        // Held by another program, often an antivirus. It must not stay: try again.
        removeLater(file)
      }
    }, FILE_LIFETIME_MS)
    timer.unref()
    timers.add(timer)
  }

  return {
    /** @param {VlcPlayRequest} request @returns {Promise<string>} Path of the file. */
    async write(request) {
      // The process id lets the next start tell a leftover from the folder of a running server.
      folder ??= await mkdtemp(join(root, `${FOLDER_PREFIX}${process.pid}-`))
      const file = join(folder, `${randomBytes(8).toString('hex')}.m3u`)
      await writeFile(file, formatPlaylist(request), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      removeLater(file)
      return file
    },

    dispose() {
      timers.forEach(clearTimeout)
      timers.clear()
      try {
        if (folder) rmSync(folder, { recursive: true, force: true })
      } catch {
        // Held by another program: the next start removes it.
      }
      folder = null
    },
  }
}

/** @param {number} pid */
function isRunning(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists, under another account.
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM'
  }
}

/** Removes the folders of servers that stopped without cleaning up. @param {string} [root] */
export async function removeStalePlaylists(root = tmpdir()) {
  const names = await readdir(root)
  const stale = names.filter((name) => {
    if (name === LEGACY_FOLDER) return true
    const match = new RegExp(`^${FOLDER_PREFIX}(\\d+)-`).exec(name)
    return match !== null && !isRunning(Number(match[1]))
  })
  // A folder that belongs to someone else cannot be removed: leave it.
  await Promise.allSettled(stale.map((name) => rm(join(root, name), { recursive: true, force: true })))
}
