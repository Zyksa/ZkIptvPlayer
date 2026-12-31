import { EventEmitter, once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, get, Server, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, createServer as createTcpServer, type AddressInfo } from 'node:net'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VlcPlayRequest } from '../src/contracts/vlc'
import { createSimulatedVlc } from '../tests/fixtures/simulated-vlc.mjs'
import { FakeVlc } from './testing/fake-vlc'
import { createVlcController } from './vlc/controller.mjs'
import { createApiHandler, parseRemoteUrl, startServer } from './web-server.mjs'

const handleApi = createApiHandler({ vlc: createSimulatedVlc() })

function fakeReq(url: string, headers: Record<string, string>, method = 'GET', remoteAddress = '127.0.0.1') {
  return Object.assign(new EventEmitter(), { url, method, headers, socket: { remoteAddress } }) as unknown as IncomingMessage
}

function fakeRes() {
  const res = {
    status: 0,
    body: '',
    headersSent: false,
    writeHead(status: number) {
      res.status = status
      res.headersSent = true
      return res
    },
    end(chunk?: string) {
      if (chunk) res.body += chunk
    },
  }
  return res as typeof res & ServerResponse
}

const ipv6 = Object.values(networkInterfaces()).flat().some((entry) => entry?.address === '::1')

const TRUSTED = { host: 'localhost:14300', 'x-zkplayer': '1' }

async function call(handler: typeof handleApi, method: string, path: string, body?: unknown) {
  const req = fakeReq(path, TRUSTED, method)
  const res = fakeRes()
  const handled = handler(req, res)
  if (body !== undefined) req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
  req.emit('end')
  await handled
  return { status: res.status, body: JSON.parse(res.body) }
}

const playRequest = (patch: Record<string, unknown> = {}): VlcPlayRequest => ({
  scope: 'account-1',
  kind: 'vod',
  queue: [{ key: 'movie:1', url: 'http://tv.example/movie/u/p/1.mkv', title: 'Film' }],
  startAt: 120,
  options: { hardwareDecoding: true, networkCachingMs: 1500 },
  ...patch,
})

describe('parseRemoteUrl', () => {
  it('accepts network stream URLs', () => {
    expect(parseRemoteUrl('http://host:8080/live/u/p/1.ts')?.href).toBe('http://host:8080/live/u/p/1.ts')
    expect(parseRemoteUrl('rtmp://host/app')).not.toBeNull()
    expect(parseRemoteUrl('udp://@239.0.0.1:1234')?.hostname).toBe('239.0.0.1')
  })

  it('rejects local files, VLC options and junk', () => {
    expect(parseRemoteUrl('file:///C:/Windows/win.ini')).toBeNull()
    expect(parseRemoteUrl('--extraintf=lua')).toBeNull()
    expect(parseRemoteUrl('')).toBeNull()
    expect(parseRemoteUrl(42)).toBeNull()
    for (const url of ['rtsp:C:\\x', 'udp:--x', 'rtmp:///x', 'rtp://@', 'mms:x']) expect(parseRemoteUrl(url), url).toBeNull()
  })
})

describe('handleApi', () => {
  it('ignores non-API paths', async () => {
    const res = fakeRes()
    expect(await handleApi(fakeReq('/index.html', { host: 'localhost:14300' }), res)).toBe(false)
  })

  it('rejects calls without the app header (cross-site requests)', async () => {
    const res = fakeRes()
    await handleApi(fakeReq('/api/health', { host: 'localhost:14300' }), res)
    expect(res.status).toBe(403)
  })

  it('rejects foreign Host headers (DNS rebinding)', async () => {
    const res = fakeRes()
    await handleApi(fakeReq('/api/health', { host: 'evil.example:14300', 'x-zkplayer': '1' }), res)
    expect(res.status).toBe(403)
  })

  it('rejects another machine, whatever its headers say', async () => {
    const res = fakeRes()
    await handleApi(fakeReq('/api/health', TRUSTED, 'GET', '192.168.1.20'), res)
    expect(res.status).toBe(403)
    const mapped = fakeRes()
    await handleApi(fakeReq('/api/health', TRUSTED, 'GET', '::ffff:127.0.0.1'), mapped)
    expect(mapped.status).toBe(200)
  })

  it('answers trusted calls', async () => {
    const res = fakeRes()
    await handleApi(fakeReq('/api/health', { host: '127.0.0.1:14300', 'x-zkplayer': '1' }), res)
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ ok: true, app: 'zkplayer', version: expect.stringMatching(/^\d+\.\d+\.\d+/) })
  })

  it('refuses to relay non-http URLs', async () => {
    for (const url of ['file:///etc/passwd', 'rtmp://host/app', '', undefined]) {
      expect(await call(handleApi, 'POST', '/api/fetch', { url })).toMatchObject({ status: 400, body: { error: { code: 'invalid_url' } } })
    }
    expect((await call(handleApi, 'POST', '/api/fetch', 'not json')).status).toBe(400)
  })

  it('answers 404 to an unknown route', async () => {
    expect(await call(handleApi, 'GET', '/api/nope')).toMatchObject({ status: 404, body: { error: { code: 'unknown' } } })
  })

  it('gives the version without calling GitHub by default', async () => {
    expect(await call(handleApi, 'GET', '/api/info')).toEqual({
      status: 200,
      body: { version: expect.any(String), latestVersion: null, releaseUrl: null, canUpdate: false },
    })
  })
})

describe('POST /api/vlc', () => {
  const post = (vlc: ReturnType<typeof createSimulatedVlc>, body: unknown) => call(createApiHandler({ vlc }), 'POST', '/api/vlc', body)

  it('hands the stream and its cleaned title to the injected VLC', async () => {
    const vlc = createSimulatedVlc()
    const [item] = playRequest().queue
    const { status, body } = await post(vlc, playRequest({ queue: [{ ...item, title: 'Info\n24', extra: 1 }], path: 'C:\\evil.exe' }))
    expect(status).toBe(200)
    expect(body).toMatchObject({ session: { scope: 'account-1', phase: 'opening', currentKey: 'movie:1', position: 120 }, previous: null })
    expect(vlc.requests).toEqual([playRequest({ queue: [{ ...item, title: 'Info 24' }] })])
  })

  it('keeps the lone @ that makes VLC listen to a multicast group', async () => {
    const vlc = createSimulatedVlc()
    const urls = ['udp://@239.0.0.1:1234', 'rtp://@239.0.0.1:5004', 'udp://239.0.0.1:1234', 'http://@tv.example/1.ts']
    const queue = urls.map((url, i) => ({ key: `live:${i}`, url, title: '' }))
    await post(vlc, playRequest({ kind: 'live', queue }))
    expect(vlc.requests[0].queue.map((item) => item.url)).toEqual([...urls.slice(0, 3), 'http://tv.example/1.ts'])
  })

  it('refuses a local file without calling VLC, and reports a missing VLC', async () => {
    const vlc = createSimulatedVlc({ mode: 'missing' })
    const refused = await post(vlc, playRequest({ queue: [...playRequest().queue, { key: 'a', url: 'file:///C:/a.mkv', title: '' }] }))
    expect(refused).toMatchObject({ status: 400, body: { error: { code: 'invalid_url' } } })
    expect(vlc.requests).toHaveLength(0)

    const missing = await post(vlc, playRequest())
    expect(missing.status).toBe(404)
    expect(missing.body.error).toEqual({ code: 'vlc_not_found', message: expect.stringContaining('VLC est introuvable') })
    vlc.setMode('launch-fails')
    expect(await post(vlc, playRequest())).toMatchObject({ status: 500, body: { error: { code: 'vlc_failed' } } })
  })

  it('refuses malformed requests', async () => {
    const vlc = createSimulatedVlc()
    const [item] = playRequest().queue
    const malformed: unknown[] = [
      'not json', 'null', '[]', '{}',
      playRequest({ scope: '' }),
      playRequest({ kind: 'movie' }),
      playRequest({ queue: [] }),
      playRequest({ queue: Array(201).fill(item) }),
      playRequest({ queue: [{ ...item, key: 3 }] }),
      playRequest({ startAt: -1 }),
      playRequest({ startAt: '12' }),
      playRequest({ options: { hardwareDecoding: 'yes', networkCachingMs: 1500 } }),
      playRequest({ options: { hardwareDecoding: true, networkCachingMs: 1e9 } }),
    ]
    for (const body of malformed) expect((await post(vlc, body)).status, JSON.stringify(body)).toBe(400)
    expect(vlc.requests).toHaveLength(0)
  })

  it('accepts 200 episodes and refuses more than 512 KB', async () => {
    const [item] = playRequest().queue
    const queue = Array.from({ length: 200 }, (_, i) => ({ ...item, key: `episode:1:${i}` }))
    expect((await post(createSimulatedVlc(), playRequest({ queue }))).status).toBe(200)
    const large = playRequest({ queue: [{ ...item, title: 'x'.repeat(512 * 1024) }] })
    expect(await post(createSimulatedVlc(), large)).toMatchObject({ status: 413, body: { error: { code: 'too_large' } } })
  })

  it('hides an unexpected error, and logs it without the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const vlc = { ...createSimulatedVlc(), play: async () => { throw new TypeError('http://tv.example/u/secret') } }
    const { status, body } = await post(vlc, playRequest())
    expect([status, body.error.code]).toEqual([500, 'unknown'])
    expect(JSON.stringify([body, log.mock.calls])).not.toContain('secret')
    expect(log.mock.calls[0].join(' ')).toContain('TypeError')
    log.mockRestore()
  })
})

describe('the other VLC routes', () => {
  it('checks VLC, reads its state and commands it', async () => {
    const vlc = createSimulatedVlc({ openingMs: 0 })
    const handler = createApiHandler({ vlc })
    expect(await call(handler, 'GET', '/api/vlc/check')).toEqual({ status: 200, body: { installed: true, version: '3.0.24' } })
    expect(await call(handler, 'GET', '/api/vlc/status')).toEqual({ status: 200, body: { session: null } })
    expect((await call(handler, 'POST', '/api/vlc/command', { type: 'toggle' })).status).toBe(409)

    await vlc.play(playRequest())
    expect(await call(handler, 'GET', '/api/vlc/status')).toMatchObject({ body: { session: { phase: 'playing' } } })
    expect(await call(handler, 'POST', '/api/vlc/command', { type: 'toggle' })).toMatchObject({ status: 200, body: { session: { phase: 'paused' } } })
    expect(await call(handler, 'POST', '/api/vlc/command', { type: 'seek', position: 60 })).toMatchObject({ status: 200, body: { session: { position: 60 } } })
    for (const body of [{ type: 'format' }, { type: 'seek' }, { type: 'seek', position: '60' }, 'null']) {
      expect((await call(handler, 'POST', '/api/vlc/command', body)).status).toBe(400)
    }
  })
})

describe('startServer', () => {
  let distDir: string
  const running: ReturnType<typeof startServer>[] = []
  beforeAll(() => {
    distDir = mkdtempSync(join(tmpdir(), 'zk-dist-'))
    mkdirSync(join(distDir, 'assets'))
    writeFileSync(join(distDir, 'index.html'), '<title>ZkPlayer</title>')
    writeFileSync(join(distDir, 'assets', 'app.js'), 'export {}')
  })
  afterAll(() => rmSync(distDir, { recursive: true, force: true }))

  let log: string[]
  beforeEach(() => {
    log = []
    vi.spyOn(console, 'log').mockImplementation((...parts) => { log.push(parts.join(' ')) })
    vi.spyOn(console, 'error').mockImplementation((...parts) => { log.push(parts.join(' ')) })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    for (const server of running.splice(0)) {
      server.close()
      server.closeAllConnections()
    }
  })

  /** Free on 127.0.0.1, where Windows picks from a crowded range, and almost surely on ::1. */
  async function freePort() {
    const probe = createTcpServer().listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const { port } = probe.address() as AddressInfo
    probe.close()
    await once(probe, 'close')
    return port
  }

  async function start(options: Partial<Parameters<typeof startServer>[0]> = {}) {
    const server = startServer({ port: await freePort(), open: false, vlc: createSimulatedVlc(), distDir, checkUpdates: false, ...options })
    running.push(server)
    await once(server, 'listening')
    return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
  }
  const api = { headers: { 'X-ZkPlayer': '1' } }

  it('serves the interface with its security headers', async () => {
    const { url } = await start()
    const page = await fetch(url)
    expect(await page.text()).toContain('ZkPlayer')
    expect(Object.fromEntries(page.headers)).toMatchObject({
      'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: http: https:; connect-src 'self'; worker-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-opener-policy': 'same-origin',
      // Otherwise an image of another site can tell that ZkPlayer runs.
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'no-cache',
    })
    const script = await fetch(`${url}/assets/app.js`)
    expect([script.status, script.headers.get('content-type'), script.headers.get('cache-control')])
      .toEqual([200, 'text/javascript; charset=utf-8', 'public, max-age=31536000, immutable'])
  })

  it('answers 404 for a missing file rather than caching the page in its place', async () => {
    const { url } = await start()
    expect((await fetch(`${url}/assets/old.js`)).status).toBe(404)
    expect((await fetch(`${url}/..%2f..%2fpackage.json`)).status).toBe(403)
    // A backslash only separates folders on Windows. Elsewhere, this is the name of a missing file.
    expect((await fetch(`${url}/..%5c..%5cpackage.json`)).status).toBe(process.platform === 'win32' ? 403 : 404)
    expect((await fetch(url, { method: 'POST' })).status).toBe(405)
  })

  it('refuses a foreign Host for the page as well', async () => {
    const { url } = await start()
    const [response] = await once(get(url, { headers: { Host: 'evil.example' } }), 'response') as [IncomingMessage]
    response.resume()
    expect(response.statusCode).toBe(403)
  })

  it('tells the user to keep its window, and opens the browser', async () => {
    const openBrowser = vi.fn()
    const { url } = await start({ open: true, openBrowser })
    const { port } = new URL(url)
    expect(openBrowser).toHaveBeenCalledWith(`http://localhost:${port}`)
    expect(log.join('\n')).toContain('ZkPlayer est ouvert dans votre navigateur. Réduisez cette fenêtre, ne la fermez pas.')
  })

  it('opens the browser when ZkPlayer already runs on the port', async () => {
    const { url } = await start()
    const openBrowser = vi.fn()
    const port = Number(new URL(url).port)
    const code = await new Promise((exit) => { startServer({ port, vlc: createSimulatedVlc(), distDir, openBrowser, exit }) })
    expect(code).toBe(0)
    expect(openBrowser).toHaveBeenCalledWith(`http://localhost:${port}`)
  })

  // `localhost` is ::1 first for browsers: left free, another account of the computer could answer there.
  it.runIf(ipv6)('answers on ::1 as well, and stops there too', async () => {
    const { server, url } = await start()
    const { port } = new URL(url)
    const page = await fetch(`http://[::1]:${port}/`)
    expect(await page.text()).toContain('ZkPlayer')
    const [foreign] = await once(get(`http://[::1]:${port}/`, { headers: { Host: 'evil.example' } }), 'response') as [IncomingMessage]
    foreign.resume()
    expect(foreign.statusCode).toBe(403)

    // Neither an idle connection nor one in the middle of a request may delay the end.
    const pending = connect(Number(port), '::1')
    pending.on('error', () => {})
    await once(pending, 'connect')
    pending.write('GET / HTTP/1.1\r\n')
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
    await expect(fetch(`http://[::1]:${port}/`)).rejects.toThrow()
    await expect(fetch(url)).rejects.toThrow()
  })

  it.runIf(ipv6)('answers the request to quit received on ::1, then stops', async () => {
    const { server, url } = await start()
    const closed = once(server, 'close')
    const response = await fetch(`http://[::1]:${new URL(url).port}/api/quit`, { method: 'POST', ...api })
    expect([response.status, await response.json()]).toEqual([202, { ok: true }])
    await closed
  })

  it.runIf(ipv6)('does not start when another program holds ::1, and releases 127.0.0.1', async () => {
    const port = await freePort()
    const other = createServer((_, res) => res.end('<title>Not ZkPlayer</title>')).listen(port, '::1')
    await once(other, 'listening')
    const openBrowser = vi.fn()
    const code = await new Promise((exit) => { startServer({ port, vlc: createSimulatedVlc(), distDir, openBrowser, exit }) })
    expect(code).toBe(1)
    expect(openBrowser).not.toHaveBeenCalled()
    await expect(fetch(`http://127.0.0.1:${port}/`)).rejects.toThrow()
    other.close()
  })

  it('starts on a computer without IPv6', async () => {
    for (const code of ['EADDRNOTAVAIL', 'EAFNOSUPPORT']) {
      const listen = Server.prototype.listen
      const spy = vi.spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server, ...args: unknown[]) {
        if (args[1] !== '::1') return listen.apply(this, args as Parameters<Server['listen']>)
        process.nextTick(() => this.emit('error', Object.assign(new Error(code), { code })))
        return this
      })
      const { server, url } = await start()
      spy.mockRestore()
      expect((await fetch(url)).status).toBe(200)
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    }
  })

  it('explains, without opening anything, when another program holds the port', async () => {
    const other = createServer((_, res) => res.end('{"ok":true}')).listen(0, '127.0.0.1')
    await once(other, 'listening')
    const openBrowser = vi.fn()
    const { port } = other.address() as AddressInfo
    const code = await new Promise((exit) => { startServer({ port, vlc: createSimulatedVlc(), distDir, openBrowser, exit }) })
    expect(code).toBe(1)
    expect(openBrowser).not.toHaveBeenCalled()
    expect(log.join('\n')).toContain(`Le port ${port} est déjà utilisé par un autre programme`)
    other.close()
  })

  it('quits on request, leaves VLC open and releases its controller', async () => {
    const vlc = { ...createSimulatedVlc(), dispose: vi.fn() }
    const { server, url } = await start({ vlc })
    const closed = once(server, 'close')
    const response = await fetch(`${url}/api/quit`, { method: 'POST', ...api })
    expect(response.status).toBe(202)
    await closed
    expect(vlc.dispose).toHaveBeenCalled()
    expect((await call(handleApi, 'POST', '/api/quit')).status).toBe(404)
  })

  it('plays, follows and commands VLC over real sockets', async () => {
    const root = mkdtempSync(join(tmpdir(), 'zk-api-'))
    const fake = new FakeVlc({ sockets: true, startupMs: 0, openingMs: 0 })
    const vlc = createVlcController({ spawn: fake.spawn, locate: async () => ({ path: join(root, 'vlc.exe'), version: '3.0.24' }), tempRoot: root })
    const { server, url } = await start({ vlc })
    const post = (path: string, body: unknown) => fetch(url + path, { method: 'POST', body: JSON.stringify(body), ...api }).then((response) => response.json())

    const { session } = await post('/api/vlc', playRequest())
    expect(session).toMatchObject({ phase: 'opening', tracked: true, position: 120 })
    await vi.waitFor(async () => {
      const status = await (await fetch(`${url}/api/vlc/status`, api)).json()
      expect(status.session).toMatchObject({ phase: 'playing', duration: 1000 })
      expect(status.session.position).toBeGreaterThan(120)
    }, { timeout: 5_000, interval: 100 })
    expect(await post('/api/vlc/command', { type: 'toggle' })).toMatchObject({ session: { phase: 'paused' } })

    const closed = once(server, 'close')
    await post('/api/quit', {})
    await closed
    expect(fake.last.exited).toBe(false)
    fake.last.exit()
    rmSync(root, { recursive: true, force: true })
  })
})
