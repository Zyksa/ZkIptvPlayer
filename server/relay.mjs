// @ts-check
// Relays a catalog request: providers send no CORS headers, so the browser
// cannot read their answers by itself.

import { once } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import { pipeline } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { appError } from './errors.mjs'

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { Readable } from 'node:stream' */

export const RELAY_LIMITS = {
  connectMs: 15_000,
  /** Without any data. There is no limit on the whole download. */
  idleMs: 20_000,
  maxBytes: 200 * 1024 * 1024,
  maxRedirects: 5,
}
/** @typedef {typeof RELAY_LIMITS} RelayLimits */

export const CATALOG_PROTOCOLS = new Set(['http:', 'https:'])

const REQUEST_HEADERS = {
  // Some providers refuse clients they do not know.
  'User-Agent': 'VLC/3.0.21 LibVLC/3.0.21',
  Accept: '*/*',
  'Accept-Encoding': 'gzip, br',
}

/** @param {URL} url @param {AbortSignal} signal @param {RelayLimits} limits @returns {Promise<IncomingMessage>} */
function open(url, signal, { connectMs, idleMs }) {
  return new Promise((resolve, reject) => {
    const secure = url.protocol === 'https:'
    // One connection per request: providers close idle ones without notice.
    const request = (secure ? https : http).get(url, { agent: false, signal, headers: REQUEST_HEADERS })
    const giveUp = () => request.destroy(appError('timeout'))
    let timer = setTimeout(giveUp, connectMs)
    request.once('socket', (socket) => {
      socket.once(secure ? 'secureConnect' : 'connect', () => {
        clearTimeout(timer)
        timer = setTimeout(giveUp, idleMs)
      })
    })
    request.once('response', (response) => {
      clearTimeout(timer)
      resolve(response)
    })
    request.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

/** @param {URL} target @param {AbortSignal} signal @param {RelayLimits} limits */
async function openFollowingRedirects(target, signal, limits) {
  let url = target
  for (let redirects = 0; ; redirects++) {
    const response = await open(url, signal, limits)
    const status = response.statusCode ?? 0
    if (status >= 200 && status < 300) return response

    response.destroy()
    const { location } = response.headers
    const next = status >= 300 && status < 400 && location && URL.canParse(location, url.href) ? new URL(location, url) : null
    if (!next || !CATALOG_PROTOCOLS.has(next.protocol) || redirects === limits.maxRedirects) throw appError('http', status)
    url = next
  }
}

/** @param {IncomingMessage} response @returns {Readable} */
function decompress(response) {
  const encoding = response.headers['content-encoding']?.trim().toLowerCase()
  const decoder = encoding === 'gzip' || encoding === 'x-gzip' ? createGunzip()
    : encoding === 'br' ? createBrotliDecompress()
    : encoding === 'deflate' ? createInflate()
    : null
  // Errors reach the reader of the returned stream, which is destroyed with them.
  return decoder ? pipeline(response, decoder, () => {}) : response
}

/**
 * Rejects with an AppError code as long as nothing was sent. Later on, it cuts the
 * connection: the browser must not take half a catalog for a whole one.
 * @param {URL} target
 * @param {ServerResponse} res
 * @param {RelayLimits} [limits]
 */
export async function relayCatalog(target, res, limits = RELAY_LIMITS) {
  const abort = new AbortController()
  res.once('close', () => abort.abort())
  /** @type {NodeJS.Timeout | undefined} */
  let idleTimer
  try {
    const response = await openFollowingRedirects(target, abort.signal, limits)
    const body = decompress(response)
    const declared = Number(response.headers['content-length'] ?? 0)
    if (declared > limits.maxBytes) {
      response.destroy()
      throw appError('too_large')
    }
    res.writeHead(200, {
      'Content-Type': response.headers['content-type'] ?? 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(body === response && declared > 0 ? { 'Content-Length': declared } : {}),
    })

    // Counts only the time spent waiting for the provider, not for the browser.
    const waitForData = () => { idleTimer = setTimeout(() => body.destroy(appError('timeout')), limits.idleMs) }
    let received = 0
    waitForData()
    for await (const chunk of body) {
      clearTimeout(idleTimer)
      received += chunk.length
      if (received > limits.maxBytes) throw appError('too_large')
      if (!res.write(chunk)) await once(res, 'drain', { signal: abort.signal })
      waitForData()
    }
    res.end()
  } catch (error) {
    // The browser went away: nobody is left to answer.
    if (abort.signal.aborted) return
    if (res.headersSent) {
      res.destroy()
      return
    }
    const code = /** @type {{ code?: unknown }} */ (error).code
    throw code === 'http' || code === 'timeout' || code === 'too_large' ? error : appError('unreachable')
  } finally {
    clearTimeout(idleTimer)
  }
}
