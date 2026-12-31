import type { SpawnOptions } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSimulatedVlc } from '../tests/fixtures/simulated-vlc.mjs'
import { createApiHandler } from './api.mjs'
import { createUpdater, isNewerVersion } from './update.mjs'

const ARCHIVE = 'ZkPlayer-web-9.1.0-windows-x64.zip'
const FILES: Record<string, string> = {
  '/download/v9.1.0/SHA256SUMS': 'sums',
  [`/download/v9.1.0/${ARCHIVE}`]: 'archive',
}

let place: string
let root: URL
beforeAll(() => {
  place = mkdtempSync(join(tmpdir(), 'zk-update-'))
  mkdirSync(join(place, 'app'))
  for (const file of ['ZkPlayer.cmd', 'app/install.ps1', 'app/version.json']) writeFileSync(join(place, file), '{}')
  root = pathToFileURL(`${join(place, 'app')}/`)
})
afterAll(() => rmSync(place, { recursive: true, force: true }))

const servers: Server[] = []
let log: ReturnType<typeof vi.spyOn>
beforeEach(() => { log = vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => {
  log.mockRestore()
  for (const server of servers.splice(0)) {
    server.close()
    server.closeAllConnections()
  }
})

const serveFiles: RequestListener = (req, res) => {
  const body = FILES[req.url ?? '']
  res.writeHead(body ? 200 : 404).end(body)
}

async function create(listener: RequestListener = serveFiles, options: Partial<Parameters<typeof createUpdater>[0]> = {}) {
  const server = createServer(listener).listen(0, '127.0.0.1')
  servers.push(server)
  await once(server, 'listening')
  const child = new EventEmitter()
  const spawn = vi.fn((_command: string, _args: string[], _options: SpawnOptions) => child)
  const releasesUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const updater = createUpdater({ port: 14_300, root, releasesUrl, platform: 'win32', spawn, ...options })
  return { updater, child, spawn }
}

describe('isNewerVersion', () => {
  it('compares numbers, not letters', () => {
    expect(isNewerVersion('2.10.0', '2.9.3')).toBe(true)
    for (const [candidate, current] of [['2.1.0', '2.1.0'], ['2.1.0', '2.10.0'], ['2.1.0', '2.1.0-beta']]) {
      expect(isNewerVersion(candidate, current), `${candidate} ${current}`).toBe(false)
    }
  })
})

describe('createUpdater', () => {
  it('only works in the published archive, under Windows', async () => {
    expect((await create()).updater.available).toBe(true)
    expect((await create(serveFiles, { platform: 'linux' })).updater.available).toBe(false)
    // This repository.
    expect(createUpdater({ port: 1, platform: 'win32' }).available).toBe(false)
  })

  it('downloads the archive and its checksums, then hands them to its own install.ps1', async () => {
    const { updater, child, spawn } = await create()
    updater.start('9.1.0')
    expect(updater.status()).toEqual({ phase: 'downloading', progress: 0 })
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
    expect(updater.status()).toEqual({ phase: 'installing', progress: null })

    const [command, , options] = spawn.mock.calls[0]
    expect(command).toMatch(/powershell\.exe$/)
    // That it really runs and outlives the server is checked in packaging/windows/package.test.mjs.
    const install = options.env?.ZKPLAYER_INSTALL ?? ''
    const archive = /-Archive "([^"]+)"/.exec(install)?.[1] ?? ''
    expect(install).toMatch(/-ExecutionPolicy Bypass -File /)
    expect(install.slice(install.indexOf('-File'))).toBe(
      `-File "${join(place, 'app', 'install.ps1')}" -Update -InstallDir "${place}" -Archive "${archive}" -Port 14300`)
    expect(readFileSync(archive, 'utf8')).toBe('archive')
    expect(readFileSync(join(dirname(archive), 'SHA256SUMS'), 'utf8')).toBe('sums')

    // Too late, and one at a time.
    updater.cancel()
    updater.start('9.1.0')
    expect(updater.status().phase).toBe('installing')
    expect(spawn).toHaveBeenCalledTimes(1)

    child.emit('exit', 1)
    await vi.waitFor(() => expect(updater.status()).toEqual({ phase: 'failed', progress: null }))
    expect(existsSync(dirname(archive))).toBe(false)
  })

  it('fails without starting anything when a file is missing, and can try again', async () => {
    const { updater, spawn } = await create()
    updater.start('9.2.0')
    await vi.waitFor(() => expect(updater.status().phase).toBe('failed'))
    expect(spawn).not.toHaveBeenCalled()
    updater.start('9.1.0')
    await vi.waitFor(() => expect(spawn).toHaveBeenCalled())
  })

  it('tells how far the download is, and drops it on request', async () => {
    const { updater, spawn } = await create((req, res) => {
      if (req.url?.endsWith('SHA256SUMS')) res.end('sums')
      else res.writeHead(200, { 'Content-Length': '8' }).write('half')
    })
    updater.start('9.1.0')
    await vi.waitFor(() => expect(updater.status()).toEqual({ phase: 'downloading', progress: 0.5 }))
    updater.cancel()
    expect(updater.status()).toEqual({ phase: 'idle', progress: null })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(updater.status().phase).toBe('idle')
    expect(spawn).not.toHaveBeenCalled()
    expect(log).not.toHaveBeenCalled()
  })
})

describe('/api/update', () => {
  async function call(handler: ReturnType<typeof createApiHandler>, route: string) {
    const [method, url] = route.split(' ')
    const req = Object.assign(new EventEmitter(), {
      method, url, headers: { host: 'localhost:14300', 'x-zkplayer': '1' }, socket: { remoteAddress: '127.0.0.1' },
    }) as unknown as IncomingMessage
    const res = { status: 0, body: '', writeHead(status: number) { res.status = status }, end(body: string) { res.body = body } }
    await handler(req, res as unknown as ServerResponse)
    return { status: res.status, body: JSON.parse(res.body) }
  }
  const updater = () => ({ available: true, start: vi.fn(), cancel: vi.fn(), status: () => ({ phase: 'idle' as const, progress: null }) })
  const publish = (version: string) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({
    tag_name: `v${version}`, html_url: `https://github.com/Zyksa/ZkIptvPlayer/releases/tag/v${version}`,
  }))
  afterEach(() => vi.restoreAllMocks())

  it('installs the latest version, chosen by the server', async () => {
    publish('999.0.0')
    const mine = updater()
    const handler = createApiHandler({ vlc: createSimulatedVlc(), checkUpdates: true, updater: mine })
    expect(await call(handler, 'GET /api/info')).toMatchObject({ body: { latestVersion: '999.0.0', canUpdate: true } })
    expect(await call(handler, 'POST /api/update')).toMatchObject({ status: 202, body: { version: expect.stringMatching(/^\d/), phase: 'idle' } })
    expect(mine.start).toHaveBeenCalledWith('999.0.0')
    expect((await call(handler, 'POST /api/update/cancel')).status).toBe(200)
    expect(mine.cancel).toHaveBeenCalled()
  })

  it('never goes back to an older version', async () => {
    publish('0.0.1')
    const mine = updater()
    const handler = createApiHandler({ vlc: createSimulatedVlc(), checkUpdates: true, updater: mine })
    expect((await call(handler, 'POST /api/update')).status).toBe(409)
    expect(mine.start).not.toHaveBeenCalled()
  })

  it('does not exist where it cannot work', async () => {
    const handler = createApiHandler({ vlc: createSimulatedVlc(), updater: { ...updater(), available: false } })
    for (const route of ['GET /api/update', 'POST /api/update', 'POST /api/update/cancel']) expect((await call(handler, route)).status).toBe(404)
  })
})
