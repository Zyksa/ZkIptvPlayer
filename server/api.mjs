// @ts-check
// Routes under /api. Every failure has the same shape:
//   { "error": { "code": AppErrorCode, "message": string, "status"?: number } }

import { appError } from './errors.mjs'
import { createAppInfo, readVersion } from './info.mjs'
import { CATALOG_PROTOCOLS, relayCatalog } from './relay.mjs'
import { isNewerVersion } from './update.mjs'

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { VlcCommand, VlcPlayRequest } from '../src/contracts/vlc' */
/** @import { Updater } from './update.mjs' */
/** @import { VlcController } from './vlc/controller.mjs' */

// Header the app sends on every API call. A custom header forces a CORS
// preflight, which this server never approves, so other websites open in the
// browser cannot drive these endpoints.
export const API_HEADER = 'x-zkplayer'
export const APP_NAME = 'zkplayer'
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const STREAM_PROTOCOLS = new Set(['http:', 'https:', 'rtmp:', 'rtsp:', 'udp:', 'rtp:', 'mms:'])

const MAX_BODY_BYTES = 512 * 1024
const MAX_URL_LENGTH = 4096
const MAX_TITLE_LENGTH = 200
const MAX_ID_LENGTH = 300
const MAX_QUEUE_LENGTH = 200
const MAX_CACHING_MS = 60_000

/** Errors the interface knows, by code. @type {Record<string, { httpStatus: number, message: string }>} */
const KNOWN_ERRORS = {
  invalid_url: { httpStatus: 400, message: 'Adresse invalide.' },
  http: { httpStatus: 502, message: 'Le fournisseur a refusé la demande.' },
  unreachable: { httpStatus: 502, message: 'Le fournisseur est injoignable.' },
  timeout: { httpStatus: 504, message: 'Le fournisseur ne répond pas.' },
  too_large: { httpStatus: 502, message: 'La réponse du fournisseur est trop volumineuse.' },
  vlc_not_found: { httpStatus: 404, message: 'VLC est introuvable. Installez-le, puis réessayez.' },
  vlc_failed: { httpStatus: 500, message: 'VLC n\'a pas répondu. Réessayez.' },
}

/** @param {ServerResponse} res @param {number} httpStatus @param {unknown} body @param {Record<string, string>} [headers] */
function sendJson(res, httpStatus, body, headers) {
  res.writeHead(httpStatus, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}

/** @param {ServerResponse} res @param {number} httpStatus @param {string} message @param {string} [code] */
function sendError(res, httpStatus, message, code = 'unknown') {
  sendJson(res, httpStatus, { error: { code, message } })
}

/** Refuses other machines, and pages of other sites whose name points here (DNS rebinding). @param {IncomingMessage} req */
export function isLocalRequest(req) {
  const address = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
  const hostname = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase()
  return (address === '::1' || address.startsWith('127.')) && LOCAL_HOSTS.has(hostname)
}

/**
 * Parses a stream/catalog URL and only accepts network protocols (no file:, no VLC options).
 * @param {unknown} raw
 */
export function parseRemoteUrl(raw, protocols = STREAM_PROTOCOLS) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_URL_LENGTH) return null
  try {
    const url = new URL(raw)
    // Without a host, VLC would read `rtsp:C:\x` or `udp:--x` in its own way.
    return protocols.has(url.protocol) && url.hostname ? url : null
  } catch {
    return null
  }
}

/**
 * VLC reads `udp://@group:port` as "listen to this group", and URL drops that lone `@`.
 * @param {URL} url @param {string} raw
 */
function toStreamAddress(url, raw) {
  const listens = /^\s*(udp|rtp):\/\/@/i.test(raw)
  return listens ? url.href.replace('://', '://@') : url.href
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const isObject = (value) => typeof value === 'object' && value !== null
/** @param {unknown} value @returns {value is string} */
const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH
/** @param {unknown} value @returns {value is number} */
const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0

/**
 * Copies the known fields one by one.
 * @param {unknown} body
 * @returns {VlcPlayRequest | null} null when malformed. Throws `invalid_url` for an address VLC must not open.
 */
function parsePlayRequest(body) {
  if (!isObject(body)) return null
  const { scope, kind, queue, startAt, options } = body
  if (!isId(scope) || (kind !== 'live' && kind !== 'vod') || !isPositive(startAt)) return null
  if (!isObject(options) || typeof options.hardwareDecoding !== 'boolean') return null
  if (!isPositive(options.networkCachingMs) || options.networkCachingMs > MAX_CACHING_MS) return null
  if (!Array.isArray(queue) || queue.length === 0 || queue.length > MAX_QUEUE_LENGTH) return null

  const items = []
  for (const item of queue) {
    if (!isObject(item) || !isId(item.key) || typeof item.title !== 'string') return null
    const url = parseRemoteUrl(item.url)
    if (!url) throw appError('invalid_url')
    items.push({
      key: item.key,
      url: toStreamAddress(url, String(item.url)),
      title: item.title.replace(/[\r\n]+/g, ' ').slice(0, MAX_TITLE_LENGTH).trim(),
    })
  }
  return {
    scope,
    kind,
    queue: items,
    startAt,
    options: { hardwareDecoding: options.hardwareDecoding, networkCachingMs: options.networkCachingMs },
  }
}

/** @param {unknown} body @returns {VlcCommand | null} */
function parseCommand(body) {
  if (!isObject(body)) return null
  if (body.type === 'toggle' || body.type === 'stop' || body.type === 'next') return { type: body.type }
  if (body.type === 'seek' && isPositive(body.position)) return { type: 'seek', position: body.position }
  return null
}

/** @param {IncomingMessage} req @returns {Promise<{ value: unknown } | 'malformed' | 'too_large'>} */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    /** @type {Buffer[]} */
    const chunks = []
    req.on('data', (/** @type {Buffer} */ chunk) => {
      size += chunk.length
      // The rest is read and dropped, so that the browser gets the answer.
      if (size > MAX_BODY_BYTES) resolve('too_large')
      else chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve({ value: JSON.parse(Buffer.concat(chunks).toString('utf8')) })
      } catch {
        resolve('malformed')
      }
    })
    req.on('error', reject)
  })
}

/**
 * Reads and checks a body. Answers by itself when it is refused.
 * @template T
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {(body: unknown) => T | null} parse
 * @returns {Promise<T | null>}
 */
async function readBody(req, res, parse) {
  const body = await readJsonBody(req)
  if (body === 'too_large') {
    sendError(res, 413, 'Demande trop volumineuse.', 'too_large')
    return null
  }
  const parsed = body === 'malformed' ? null : parse(body.value)
  if (parsed === null) sendError(res, 400, 'Demande invalide.')
  return parsed
}

/**
 * Builds the API handler shared by the standalone server and the Vite dev server.
 * `vlc` has no default, so that a test can never start the real VLC by accident.
 * The handler returns true when the request was an /api call (handled), false otherwise.
 * @param {object} options
 * @param {VlcController} options.vlc
 * @param {boolean} [options.checkUpdates] Asks GitHub for the latest version. Off by default: only the real server does it.
 * @param {Updater} [options.updater] Installs the latest version. Without it, or where it cannot work, /api/update does not exist.
 * @param {() => void} [options.onQuit] Stops the server. Without it, POST /api/quit does not exist.
 */
export function createApiHandler({ vlc, checkUpdates = false, updater, onQuit }) {
  const version = readVersion()
  const appInfo = createAppInfo({ checkUpdates, version })

  /** @type {Record<string, (req: IncomingMessage, res: ServerResponse) => Promise<void>>} */
  const routes = {
    'GET /api/health': async (_, res) => sendJson(res, 200, { ok: true, app: APP_NAME, version }),
    'GET /api/info': async (_, res) => sendJson(res, 200, { ...await appInfo(), canUpdate: updater?.available ?? false }),
    // POST: the address holds a password, and browsers write the address of a failed request in their console.
    'POST /api/fetch': async (req, res) => {
      const body = await readBody(req, res, (value) => (isObject(value) ? value : null))
      if (!body) return
      const target = parseRemoteUrl(body.url, CATALOG_PROTOCOLS)
      if (!target) throw appError('invalid_url')
      await relayCatalog(target, res)
    },
    'GET /api/vlc/check': async (_, res) => sendJson(res, 200, await vlc.check()),
    'GET /api/vlc/status': async (_, res) => sendJson(res, 200, { session: await vlc.status() }),
    'POST /api/vlc': async (req, res) => {
      const request = await readBody(req, res, parsePlayRequest)
      if (request) sendJson(res, 200, await vlc.play(request))
    },
    'POST /api/vlc/command': async (req, res) => {
      const command = await readBody(req, res, parseCommand)
      if (!command) return
      const session = await vlc.command(command)
      if (session) sendJson(res, 200, { session })
      else sendError(res, 409, 'Aucune lecture en cours dans VLC.')
    },
  }
  if (updater?.available) {
    // With the version: the page then knows when the next server has taken over.
    const status = () => ({ version, ...updater.status() })
    routes['GET /api/update'] = async (_, res) => sendJson(res, 200, status())
    routes['POST /api/update'] = async (_, res) => {
      const { latestVersion } = await appInfo()
      if (!latestVersion || !isNewerVersion(latestVersion, version)) return sendError(res, 409, 'Aucune nouvelle version à installer.')
      updater.start(latestVersion)
      sendJson(res, 202, status())
    }
    routes['POST /api/update/cancel'] = async (_, res) => {
      updater.cancel()
      sendJson(res, 200, status())
    }
  }
  if (onQuit) {
    routes['POST /api/quit'] = async (_, res) => {
      sendJson(res, 202, { ok: true }, { Connection: 'close' })
      onQuit()
    }
  }

  /** @param {IncomingMessage} req @param {ServerResponse} res @returns {Promise<boolean>} */
  return async function handleApi(req, res) {
    const url = new URL(req.url || '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/')) return false

    if (!isLocalRequest(req) || req.headers[API_HEADER] !== '1') {
      sendError(res, 403, 'Accès refusé.')
      return true
    }
    const route = `${req.method} ${url.pathname}`
    if (!Object.hasOwn(routes, route)) {
      sendError(res, 404, 'Adresse inconnue.')
      return true
    }
    try {
      await routes[route](req, res)
    } catch (error) {
      const { code, status, name } = /** @type {{ code?: string, status?: number, name?: string }} */ (error)
      const known = code !== undefined && Object.hasOwn(KNOWN_ERRORS, code) ? KNOWN_ERRORS[code] : null
      // Not the message: it may quote an address, hence a password.
      if (!known) console.error(`${route} :`, name, code ?? '')
      if (res.headersSent) res.destroy()
      else if (known) sendJson(res, known.httpStatus, { error: { code, message: known.message, status } })
      else sendError(res, 500, 'Erreur interne.')
    }
    return true
  }
}
