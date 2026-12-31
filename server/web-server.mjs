// @ts-check
// Local server of ZkPlayer.
//
// Serves the built Vue app (dist/) on http://localhost:14300, and the routes of
// api.mjs that do what a browser cannot: read the catalogs of IPTV providers,
// and play videos in VLC.
//
// No dependencies beyond Node itself, no native binary, nothing to sign.

import { spawn } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { API_HEADER, APP_NAME, createApiHandler, isLocalRequest } from './api.mjs'
import { createUpdater } from './update.mjs'
import { createVlcController } from './vlc/controller.mjs'
import { removeStalePlaylists } from './vlc/playlist.mjs'

/** @import { IncomingMessage, Server, ServerResponse } from 'node:http' */
/** @import { AddressInfo } from 'node:net' */
/** @import { Updater } from './update.mjs' */
/** @import { VlcController } from './vlc/controller.mjs' */

export { createApiHandler, parseRemoteUrl } from './api.mjs'
/** The real VLC, behind the interface injected into createApiHandler(). */
export const createSystemVlc = () => createVlcController()

/** The browser ties the user's data to this address: the port must not change. */
export const DEFAULT_PORT = 14300
const PROBE_TIMEOUT_MS = 2_000
const QUIT_GRACE_MS = 500

/** @type {Record<string, string>} */
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}

const SECURITY_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    // Posters come from the provider, often over http.
    "img-src 'self' data: http: https:",
    "connect-src 'self'",
    "worker-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

/** @param {string} path */
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** @param {IncomingMessage} req @param {ServerResponse} res @param {string} distDir */
function serveStatic(req, res, distDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  let pathname
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
  } catch {
    res.writeHead(400).end()
    return
  }
  let filePath = resolve(distDir, '.' + pathname)
  if (filePath !== distDir && !filePath.startsWith(distDir + sep)) {
    res.writeHead(403).end()
    return
  }
  if (!isFile(filePath)) {
    // A page left open across an update asks for scripts that are gone.
    if (extname(pathname)) {
      res.writeHead(404).end()
      return
    }
    filePath = join(distDir, 'index.html') // SPA fallback
  }
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (req.method === 'HEAD') res.end()
  // On failure, the pipeline cuts the connection.
  else pipeline(createReadStream(filePath), res, () => {})
}

/** @param {string} url */
function openInBrowser(url) {
  /** @type {[string, string[]]} */
  const [command, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]]
  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.on('error', () => console.log(`Ouvrez ${url} dans votre navigateur.`))
  child.unref()
}

/** @param {string} address Address and port already in use. */
async function isZkPlayer(address) {
  try {
    const response = await fetch(`http://${address}/api/health`, {
      headers: { [API_HEADER]: '1' },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    return (await response.json()).app === APP_NAME
  } catch {
    // Not HTTP, not JSON or no answer: another program.
    return false
  }
}

/** VLC, a separate process, stays open. @param {Server} server */
function stopServer(server) {
  server.close()
  setTimeout(() => server.closeAllConnections(), QUIT_GRACE_MS).unref()
}

/**
 * Makes `ipv6`, on ::1, live and stop with `server`, on 127.0.0.1. Browsers try ::1 first for
 * `localhost`: left free, a program of another account could answer there in place of ZkPlayer.
 * @param {Server} server
 * @param {Server} ipv6
 */
function tie(server, ipv6) {
  const close = server.close.bind(server)
  const closeAllConnections = server.closeAllConnections.bind(server)
  // `server` closes last: its `close` event then says that both are over.
  server.close = (callback) => {
    ipv6.close(() => close(callback))
    return server
  }
  server.closeAllConnections = () => {
    ipv6.closeAllConnections()
    closeAllConnections()
  }
}

const DEFAULT_DIST_DIR = resolve(fileURLToPath(new URL('../dist', import.meta.url)))

/**
 * @param {object} [options]
 * @param {number} [options.port]
 * @param {boolean} [options.open] Opens the browser once ready.
 * @param {VlcController} [options.vlc]
 * @param {string} [options.distDir]
 * @param {boolean} [options.checkUpdates] Asks GitHub for the latest version. Tests turn it off.
 * @param {Updater} [options.updater]
 * @param {(url: string) => void} [options.openBrowser]
 * @param {(code: number) => void} [options.exit]
 */
export function startServer({
  port = DEFAULT_PORT,
  open = true,
  vlc = createSystemVlc(),
  distDir = DEFAULT_DIST_DIR,
  checkUpdates = true,
  updater = createUpdater({ port }),
  openBrowser = openInBrowser,
  exit = process.exit,
} = {}) {
  if (!existsSync(join(distDir, 'index.html'))) {
    console.error('dist/ est introuvable. Lancez d\'abord « npm run build:web ».')
    process.exit(1)
  }

  const handleApi = createApiHandler({ vlc, checkUpdates, updater, onQuit: () => stopServer(server) })
  /** @param {IncomingMessage} req @param {ServerResponse} res */
  const handle = async (req, res) => {
    try {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
      if (!isLocalRequest(req)) {
        res.writeHead(403).end()
        return
      }
      if (!(await handleApi(req, res))) serveStatic(req, res, distDir)
    } catch (error) {
      const { name, code } = /** @type {NodeJS.ErrnoException} */ (error)
      console.error('Erreur interne :', name, code ?? '')
      if (res.headersSent) res.destroy()
      else res.writeHead(500).end()
    }
  }
  const server = createServer(handle)
  const ipv6 = createServer(handle)
  tie(server, ipv6)

  /** @param {NodeJS.ErrnoException} error @param {string} host */
  const fail = async (error, host) => {
    ipv6.close()
    if (error.code !== 'EADDRINUSE') {
      // Windows reserves port ranges for its virtual machines, and answers EACCES.
      console.error(`Le port ${port} ne peut pas être ouvert (${error.code}).`)
      exit(1)
      return
    }
    if (await isZkPlayer(`${host}:${port}`)) {
      console.log(`ZkPlayer est déjà ouvert : http://localhost:${port}`)
      if (open) openBrowser(`http://localhost:${port}`)
      exit(0)
      return
    }
    console.error(`Le port ${port} est déjà utilisé par un autre programme, ou par une ancienne version de ZkPlayer.\nFermez ce programme, puis relancez ZkPlayer.`)
    exit(1)
  }

  // Bound to loopback only: nothing on the network can reach the relay.
  /** @param {number} port */
  const listen = (port) => server.listen(port, '127.0.0.1')
  server.on('close', () => vlc.dispose())
  server.on('error', (error) => fail(error, '127.0.0.1'))
  server.on('listening', () => {
    const url = `http://localhost:${/** @type {AddressInfo} */ (server.address()).port}`
    console.log(open
      ? `\n  ZkPlayer est ouvert dans votre navigateur. Réduisez cette fenêtre, ne la fermez pas.\n  Adresse : ${url}\n`
      : `\n  ZkPlayer est prêt : ouvrez ${url} dans votre navigateur. Ne fermez pas cette fenêtre.\n`)
    if (open) openBrowser(url)
  })
  ipv6.on('error', (/** @type {NodeJS.ErrnoException} */ error) => {
    // This computer has no IPv6: nobody can listen there.
    if (error.code === 'EADDRNOTAVAIL' || error.code === 'EAFNOSUPPORT') listen(port)
    else fail(error, '[::1]')
  })
  ipv6.listen(port, '::1', () => listen(/** @type {AddressInfo} */ (ipv6.address()).port))
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Leftovers hold stream addresses. Not being able to read the temp folder must not prevent starting.
  removeStalePlaylists().catch(() => {})
  const port = Number(process.env.PORT) || DEFAULT_PORT
  const server = startServer({ port, open: !process.argv.includes('--no-open') })
  server.on('close', () => process.exit(0))
  // SIGHUP: the user closes the console window.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stopServer(server))
}
