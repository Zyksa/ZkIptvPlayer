import { once } from 'node:events'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { json } from 'node:stream/consumers'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppError } from '@/contracts'
import { serverReturns } from './server-return'
import { createWebPlatform } from './web'

const closers: (() => void)[] = []
afterEach(() => { for (const close of closers.splice(0)) close() })

async function serve(listener: RequestListener) {
  const server = createServer(listener).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const close = () => { server.close(); server.closeAllConnections() }
  closers.push(close)
  return { platform: createWebPlatform({ origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }), close }
}
const failure = (work: Promise<unknown>) => work.then(() => { throw new Error('should have failed') }, (error: AppError) => error)
const URL_WITH_PASSWORD = 'http://tv.example/player_api.php?username=u&password=p&action=a'

describe('downloads', () => {
  it('asks the local server and gives the bytes back', async () => {
    let asked: unknown = null
    const { platform } = await serve(async (req, res) => {
      const body = await json(req)
      // Never in the address: the browser console shows it when the request fails.
      asked = req.headers['x-zkplayer'] === '1' && req.url === '/api/fetch' ? body : null
      res.write('abc')
      setTimeout(() => res.end('def'), 20)
    })
    const progress: number[] = []
    const bytes = await platform.fetchBytes(URL_WITH_PASSWORD, { onProgress: (received) => progress.push(received) })
    expect(new TextDecoder().decode(bytes)).toBe('abcdef')
    expect(asked).toEqual({ url: URL_WITH_PASSWORD })
    expect(progress.at(-1)).toBe(6)
  })

  it.each([
    [504, { code: 'timeout' }, 'timeout', undefined],
    [502, { code: 'http', status: 403 }, 'http', 403],
    [502, { code: 'too_large' }, 'too_large', undefined],
    [403, { code: 'unknown' }, 'unknown', undefined],
    [500, { code: 'toString' }, 'unknown', undefined],
  ])('turns an answer %i %o into %s', async (httpStatus, error, code, status) => {
    const { platform } = await serve((_, res) => { res.writeHead(httpStatus).end(JSON.stringify({ error })) })
    expect(await failure(platform.fetchBytes(URL_WITH_PASSWORD))).toMatchObject({ code, status })
  })

  it('tells a stopped local server from a provider that hangs up', async () => {
    const cut = await serve((_, res) => { res.writeHead(200, { 'Content-Length': 10 }).write('abc', () => res.destroy()) })
    const error = await failure(cut.platform.fetchBytes(URL_WITH_PASSWORD))
    expect(error.code).toBe('unreachable')
    expect(`${error.message} ${error.detail}`).not.toContain('password')

    cut.close()
    expect((await failure(cut.platform.fetchBytes(URL_WITH_PASSWORD))).code).toBe('server_stopped')
    expect((await failure(cut.platform.vlc!.status())).code).toBe('server_stopped')
  })

  it('tells when the local server answers again', async () => {
    const { platform, close } = await serve((_, res) => { res.end('{"session":null}') })
    await platform.vlc!.status()
    const before = serverReturns.value
    await platform.vlc!.status()
    expect(serverReturns.value).toBe(before)
    close()
    await failure(platform.vlc!.status())
    await failure(platform.vlc!.status())
    const abort = new AbortController()
    abort.abort()
    await failure(platform.fetchBytes(URL_WITH_PASSWORD, { signal: abort.signal }))
    expect(serverReturns.value).toBe(before)
    const next = await serve((_, res) => { res.end('{"session":null}') })
    await next.platform.vlc!.status()
    await next.platform.vlc!.status()
    expect(serverReturns.value).toBe(before + 1)
  })

  it('stops for real when cancelled, before and during the answer', async () => {
    for (const startsAnswering of [false, true]) {
      let closed: Promise<unknown> | undefined
      const { platform } = await serve((_, res) => {
        closed = once(res, 'close')
        if (startsAnswering) res.write('abc')
      })
      const abort = new AbortController()
      const work = failure(platform.fetchBytes(URL_WITH_PASSWORD, { signal: abort.signal }))
      await new Promise((resolve) => setTimeout(resolve, 50))
      abort.abort()
      expect((await work).code).toBe('cancelled')
      await closed
    }
  })
})

describe('VLC', () => {
  it('has no session left when a command arrives too late', async () => {
    const { platform } = await serve((_, res) => { res.writeHead(409).end('{"error":{"code":"unknown"}}') })
    expect(await platform.vlc!.command({ type: 'toggle' })).toBeNull()
  })

  it('reports a missing VLC', async () => {
    const { platform } = await serve((_, res) => { res.writeHead(404).end('{"error":{"code":"vlc_not_found"}}') })
    const request = { scope: 'a', kind: 'vod' as const, queue: [], startAt: 0, options: { hardwareDecoding: true, networkCachingMs: 1 } }
    expect((await failure(platform.vlc!.play(request))).code).toBe('vlc_not_found')
  })
})
