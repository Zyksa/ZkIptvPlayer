// @ts-check
// Client of the HTTP interface built into VLC 3.

const REQUEST_TIMEOUT_MS = 2_000

/**
 * @typedef {object} VlcReading
 * @property {string} state "playing", "paused" or "stopped". A stream being opened is "playing".
 * @property {number} time Seconds. 0 while opening, and once stopped whatever the reason.
 * @property {number} length Seconds. 0 when unknown.
 * @property {string | null} uri Address of the current entry.
 * @property {boolean} repeats The user turned "repeat one" or "repeat all" on in VLC.
 */

/** @param {unknown} value */
const toSeconds = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** @param {any} node Node of playlist.json. @returns {string | null} */
function findCurrentUri(node) {
  if (node?.current) return typeof node.uri === 'string' ? node.uri : null
  if (!Array.isArray(node?.children)) return null
  for (const child of node.children) {
    const uri = findCurrentUri(child)
    if (uri !== null) return uri
  }
  return null
}

/** @param {{ fetch: typeof globalThis.fetch, port: number, password: string }} options */
export function createVlcHttpClient({ fetch, port, password }) {
  const headers = { Authorization: `Basic ${Buffer.from(`:${password}`).toString('base64')}` }

  /** @param {string} path @param {number} [timeoutMs] @returns {Promise<any>} */
  async function get(path, timeoutMs = REQUEST_TIMEOUT_MS) {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), timeoutMs)
    timer.unref()
    try {
      const response = await fetch(`http://127.0.0.1:${port}/requests/${path}`, { headers, signal: abort.signal, redirect: 'error' })
      if (!response.ok) throw new Error(`VLC answered ${response.status}`)
      return await response.json()
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    /** Rejects when VLC did not take the command. @param {string} name @param {Record<string, string>} [params] @param {number} [timeoutMs] */
    async command(name, params = {}, timeoutMs) {
      const query = Object.entries({ command: name, ...params }).map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      await get(`status.json?${query.join('&')}`, timeoutMs)
    },

    /**
     * The position and the current entry come from two requests. Reading the entry
     * before and after makes sure the position is not credited to its neighbour.
     * @returns {Promise<VlcReading | 'changing' | null>} null when VLC does not answer.
     */
    async read() {
      try {
        const before = findCurrentUri(await get('playlist.json'))
        const status = await get('status.json')
        const uri = findCurrentUri(await get('playlist.json'))
        if (before !== uri) return 'changing'
        return {
          state: String(status?.state),
          time: toSeconds(status?.time),
          length: toSeconds(status?.length),
          uri,
          repeats: status?.repeat === true || status?.loop === true,
        }
      } catch {
        return null
      }
    },
  }
}
