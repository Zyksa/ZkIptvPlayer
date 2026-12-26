// @ts-check
// Relays a catalog request: providers send no CORS headers, so the browser
// cannot read their answers by itself.

import { lookup } from 'node:dns'
import { once } from 'node:events'
import http from 'node:http'
import https from 'node:https'
import { isIP } from 'node:net'
import { pipeline } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'
import { appError } from './errors.mjs'
import { reachOf } from './reach.mjs'

/** @import { IncomingMessage, ServerResponse } from 'node:http' */
/** @import { LookupFunction } from 'node:net' */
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

/**
 * Drops the addresses closer than allowed. The connection uses what is returned here, so
 * that a name cannot pass a check, then point somewhere else.
 * @param {number} reach @returns {LookupFunction}
 */
const lookupWithin = (reach) => (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, found) => {
    const allowed = error ? [] : found.filter(({ address }) => reachOf(address) <= reach)
    if (allowed.length === 0) callback(error ?? appError('unreachable'), '')
    else if (options.all) callback(null, allowed)
    else callback(null, allowed[0].address, allowed[0].family)
  })
}

/**
 * @param {URL} url
 * @param {AbortSignal} signal
 * @param {RelayLimits} limits
 * @param {number | null} reach Closest place allowed, see reach.mjs. null for the address the user entered.
 * @returns {Promise<{ response: IncomingMessage, reach: number }>} With the place that answered.
 */
function open(url, signal, { connectMs, idleMs }, reach) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '')
    // No lookup happens for a number.
    if (reach !== null && isIP(host) && reachOf(host) > reach) throw appError('unreachable')
    const secure = url.protocol === 'https:'
    // One connection per request: providers close idle ones without notice.
    const request = (secure ? https : http).get(url, {
      agent: false, signal, headers: REQUEST_HEADERS, ...(reach === null ? {} : { lookup: lookupWithin(reach) }),
    })
    let answeredFrom = 0
    const giveUp = () => request.destroy(appError('timeout'))
    let timer = setTimeout(giveUp, connectMs)
    request.once('socket', (socket) => {
      socket.once(secure ? 'secureConnect' : 'connect', () => {
        answeredFrom = reachOf(socket.remoteAddress)
        clearTimeout(timer)
        timer = setTimeout(giveUp, idleMs)
      })
    })
    request.once('response', (response) => {
      clearTimeout(timer)
      resolve({ response, reach: answeredFrom })
    })
    request.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    // Neither an answer nor an error: the provider switched to another protocol.
    request.once('close', () => reject(appError('unreachable')))
  })
}

/** @param {URL} target @param {AbortSignal} signal @param {RelayLimits} limits */
async function openFollowingRedirects(target, signal, limits) {
  let url = target
  /** @type {number | null} */
  let reach = null
  for (let redirects = 0; ; redirects++) {
    const opened = await open(url, signal, limits, reach)
    const { response } = opened
    // Set by the address the user entered: their own server may lead to their network.
    reach ??= opened.reach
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
    // Node would wait for the first byte. If it never comes, the browser would see a
    // connection cut without any answer, like when ZkPlayer itself has stopped.
    res.flushHeaders()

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
