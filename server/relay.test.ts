import { once } from 'node:events'
import { createServer, type RequestListener, type Server, type ServerResponse } from 'node:http'
import { createServer as createTcpServer, type AddressInfo, type Server as TcpServer } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { createWebPlatform } from '../src/platform/web'
import { RELAY_LIMITS, relayCatalog } from './relay.mjs'

const servers: (Server | TcpServer)[] = []
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.close()
    if ('closeAllConnections' in server) server.closeAllConnections()
  }
})

async function listen<T extends Server | TcpServer>(server: T) {
  servers.push(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Relays `target` to a real browser-side request. */
async function relay(target: string, limits: Partial<typeof RELAY_LIMITS> = {}) {
  const host = await listen(createServer((_, res) => {
    relayCatalog(new URL(target), res, { ...RELAY_LIMITS, ...limits })
      .catch((error) => res.writeHead(599).end(JSON.stringify({ code: error.code, status: error.status })))
  }))
  return fetch(`http://${host}`)
}
const provider = async (listener: RequestListener) => `http://${await listen(createServer(listener))}`
const failure = async (response: Response) => (response.status === 599 ? response.json() : response.status)

describe('relayCatalog', () => {
  it('has the documented limits', () => {
    expect(RELAY_LIMITS).toEqual({ connectMs: 15_000, idleMs: 20_000, maxBytes: 200 * 1024 * 1024, maxRedirects: 5 })
  })

  it('returns the body as it is, and asks for compression', async () => {
    let accepted: string | undefined
    const body = JSON.stringify([{ name: 'Été 24/7' }])
    const url = await provider((req, res) => {
      accepted = String(req.headers['accept-encoding'])
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' }).end(gzipSync(body))
    })
    const response = await relay(url)
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'application/json'])
    expect(await response.text()).toBe(body)
    expect(accepted).toContain('gzip')
  })

  it('reports the status of the provider', async () => {
    const url = await provider((_, res) => res.writeHead(503).end('secret page'))
    expect(await failure(await relay(url))).toEqual({ code: 'http', status: 503 })
  })

  it('follows 5 redirects and no more', async () => {
    const url = await provider((req, res) => {
      const left = Number(req.url?.slice(1))
      if (left > 0) res.writeHead(302, { Location: `/${left - 1}` }).end()
      else res.end('arrived')
    })
    expect(await (await relay(`${url}/5`)).text()).toBe('arrived')
    expect(await failure(await relay(`${url}/6`))).toEqual({ code: 'http', status: 302 })
  })

  it('refuses a redirect to anything but http and https', async () => {
    const url = await provider((_, res) => res.writeHead(302, { Location: 'file:///etc/passwd' }).end())
    expect(await failure(await relay(url))).toEqual({ code: 'http', status: 302 })
  })

  it('reports a provider that cannot be reached', async () => {
    const url = await provider(() => {})
    const server = servers.pop()
    server?.close()
    expect(await failure(await relay(url))).toEqual({ code: 'unreachable' })
  })

  it('gives up on a connection that never completes', async () => {
    const host = await listen(createTcpServer((socket) => socket.on('error', () => {})))
    expect(await failure(await relay(`https://${host}`, { connectMs: 50 }))).toEqual({ code: 'timeout' })
  })

  it('gives up when no data comes, but never on a slow and steady download', async () => {
    const silent = await provider(() => {})
    expect(await failure(await relay(silent, { idleMs: 50 }))).toEqual({ code: 'timeout' })

    const steady = await provider(async (_, res) => {
      for (let i = 0; i < 8; i++) {
        res.write('x')
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      res.end()
    })
    expect(await (await relay(steady, { idleMs: 250 })).text()).toBe('xxxxxxxx')
  })

  it('refuses a declared size above the limit, and cuts an undeclared one', async () => {
    const declared = await provider((_, res) => res.writeHead(200, { 'Content-Length': 11 }).end('x'.repeat(11)))
    expect(await failure(await relay(declared, { maxBytes: 10 }))).toEqual({ code: 'too_large' })

    // Counted after decompression: a small answer can hide a huge one.
    const bomb = await provider((_, res) => res.writeHead(200, { 'Content-Encoding': 'gzip' }).end(gzipSync('x'.repeat(5_000_000))))
    await expect(relay(bomb, { maxBytes: 1_000_000 }).then((response) => response.text())).rejects.toThrow()
  })

  it('never passes a truncated answer for a complete one', async () => {
    const cut = await provider((_, res) => {
      res.writeHead(200)
      res.write('[{"name":')
      setTimeout(() => res.destroy(), 20)
    })
    await expect(relay(cut).then((response) => response.text())).rejects.toThrow()
  })

  it('gives up when the provider switches to another protocol', async () => {
    const host = await listen(createTcpServer((socket) => {
      socket.on('error', () => {})
      socket.once('data', () => socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n'))
    }))
    expect(await failure(await relay(`http://${host}`))).toEqual({ code: 'unreachable' })
  })

  it('stops the download when the browser goes away', async () => {
    let stopped = () => {}
    const closed = new Promise<void>((resolve) => { stopped = resolve })
    const url = await provider((_, res) => {
      res.write('x')
      res.on('close', stopped)
    })
    const response = await relay(url)
    await response.body?.cancel()
    await closed
  })
})

// What the interface concludes, through the driver it really uses.
describe('a provider that fails after its headers', () => {
  it.each<[string, (res: ServerResponse) => void]>([
    ['hangs up', (res) => { res.writeHead(200).flushHeaders(); setTimeout(() => res.destroy(), 20) }],
    ['stays silent', (res) => { res.writeHead(200).flushHeaders() }],
    ['announces a compression it does not use', (res) => { res.writeHead(200, { 'Content-Encoding': 'gzip' }).end('{"user_info":{}}') }],
  ])('is not taken for a stopped ZkPlayer when it %s', async (_, answer) => {
    const url = await provider((_, res) => answer(res))
    const local = createServer((_, res) => void relayCatalog(new URL(url), res, { ...RELAY_LIMITS, idleMs: 100 }))
    const platform = createWebPlatform({ origin: `http://${await listen(local)}` })
    await expect(platform.fetchBytes(url)).rejects.toMatchObject({ code: 'unreachable' })

    local.close()
    local.closeAllConnections()
    await expect(platform.fetchBytes(url)).rejects.toMatchObject({ code: 'server_stopped' })
  })
})
