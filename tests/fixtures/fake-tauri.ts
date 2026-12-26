// Desktop application without Tauri: the interface believes it runs in its own window, and really plays a video.
//
//   const desktop = await openFakeDesktop(page)      before the first page.goto()
//   desktop.stream = { answer: 'silent' }            what the next openings do, see StreamBehaviour
//   desktop.ffmpeg.available = false                 then finishFfmpeg() or failFfmpeg('…')
//   desktop.update = { version: '3.0.0', body: '…' } then downloadProgress(), finishDownload(), failDownload()
//   desktop.opened, desktop.commands                 what the interface asked for
//   desktop.isClosed, desktop.isFullscreen           the window
//
// The videos are generated test patterns, in formats every Chromium reads: clip.webm lasts CLIP_SECONDS, sound.webm
// has no image. FFmpeg is not needed.

import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Page } from '@playwright/test'
import type { DesktopStream, DesktopStreamRequest, DesktopStreamStatus, FfmpegStatus } from '../../src/contracts'

export const CLIP_SECONDS = 40

export interface StreamBehaviour {
  /**
   * - plays        the test pattern, whatever was asked for
   * - sound        only sound, as a radio does
   * - silent       the provider accepts the connection and never sends anything
   * - refused      the provider answers 403
   * - unsupported  what arrives is not a video
   */
  answer: 'plays' | 'sound' | 'silent' | 'refused' | 'unsupported'
  /** From the opening to the first image. The tracks are known half way. */
  delayMs?: number
  /** Announced length of a film or an episode. Longer than the clip by default. */
  durationSec?: number
  audioTracks?: DesktopStreamStatus['audioTracks']
}

export interface FakeUpdate { version: string; body: string; install?: 'works' | 'fails' | 'hangs' }

type Args = Record<string, unknown>
type Failure = { code: string; status?: number }
interface Session { id: string; request: DesktopStreamRequest; behaviour: StreamBehaviour; openedAt: number }

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown
  __TAURI_EVENT_PLUGIN_INTERNALS__?: unknown
  __fakeTauri?: { run(callback: number, message: unknown): void; emit(event: string, payload: unknown): void }
}

const CLIPS = {
  plays: readFileSync(new URL('clip.webm', import.meta.url)),
  sound: readFileSync(new URL('sound.webm', import.meta.url)),
}

/** The policy of the real window: what it forbids must fail here too. */
const { app: { security: { csp } } } = JSON.parse(readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as {
  app: { security: { csp: Record<string, string> } }
}
const POLICY = Object.entries(csp).map(([name, value]) => `${name} ${value}`).join('; ')

const failure = (code: string, status?: number): { failure: Failure } => ({ failure: { code, ...(status ? { status } : {}) } })

/** Runs in the page, before the application: what Tauri itself puts there. */
function installBridge(origin: string) {
  const callbacks = new Map<number, (message: unknown) => void>()
  const listeners = new Map<number, string>()
  let lastId = 0

  const run = (callback: number, message: unknown) => callbacks.get(callback)?.(message)
  function emit(event: string, payload: unknown): number {
    const interested = [...listeners].filter(([, name]) => name === event)
    for (const [id] of interested) run(id, { event, id, payload })
    return interested.length
  }

  async function send(command: string, args: unknown): Promise<unknown> {
    const answer = await fetch(`${origin}/invoke/${encodeURIComponent(command)}`, { method: 'POST', body: JSON.stringify(args ?? {}) })
    if (answer.headers.get('content-type') === 'application/octet-stream') return answer.arrayBuffer()
    const { value, failure } = await answer.json() as { value?: unknown; failure?: Failure }
    if (failure) throw failure
    return value
  }

  async function invoke(command: string, args: Args = {}): Promise<unknown> {
    switch (command) {
      case 'plugin:event|listen':
        listeners.set(args.handler as number, args.event as string)
        return args.handler
      case 'plugin:event|unlisten':
        listeners.delete(args.eventId as number)
        return undefined
      case 'window_close':
        // Tauri lets the page answer first, and closes the window by itself when nobody listens.
        if (emit('tauri://close-requested', null) === 0) await send('plugin:window|destroy', {})
        return undefined
      case 'window_set_fullscreen':
        await send(command, args)
        emit('tauri://resize', { width: innerWidth, height: innerHeight })
        return undefined
      default:
        return send(command, args)
    }
  }

  const target = window as unknown as TauriWindow
  target.__fakeTauri = { run, emit }
  target.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback(callback: (message: unknown) => void) {
      callbacks.set(++lastId, callback)
      return lastId
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
  }
  target.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    unregisterListener(_event: string, id: number) {
      listeners.delete(id)
      callbacks.delete(id)
    },
  }
}

export class FakeDesktop {
  stream: StreamBehaviour = { answer: 'plays' }
  ffmpeg: FfmpegStatus = { available: true, version: '9.1', phase: 'done', downloadedBytes: 0, totalBytes: 0, error: null }
  update: FakeUpdate | null = null
  /** What `open_in_vlc` answers. */
  vlc: 'works' | 'missing' = 'works'
  isFullscreen = false
  isClosed = false
  hasRestarted = false
  readonly opened: DesktopStreamRequest[] = []
  readonly commands: { name: string; args: Args }[] = []

  private session: Session | null = null
  private installing: { settle(answer: object): void } | null = null
  private downloading: { channel: number; index: number; settle(answer: object): void } | null = null

  constructor(private readonly page: Page, private readonly origin: string) {}

  // ---------------------------------------------------------------- driven by the test

  /** `ensure_ffmpeg` answers. */
  finishFfmpeg() {
    Object.assign(this.ffmpeg, { available: true, version: '9.1', phase: 'done', error: null })
    this.installing?.settle({})
    this.installing = null
  }

  failFfmpeg(message: string) {
    Object.assign(this.ffmpeg, { phase: 'error', error: message })
    this.installing?.settle(failure('timeout'))
    this.installing = null
  }

  async downloadProgress(receivedBytes: number, totalBytes: number) {
    await this.report({ event: 'Started', data: { contentLength: totalBytes } })
    await this.report({ event: 'Progress', data: { chunkLength: receivedBytes } })
  }

  async finishDownload() {
    await this.report({ event: 'Finished' })
    this.downloading?.settle({ value: 2 })
    this.downloading = null
  }

  failDownload() {
    this.downloading?.settle({ failure: 'the connection was cut' })
    this.downloading = null
  }

  private async report(message: object) {
    if (!this.downloading) throw new Error('No update is being downloaded')
    await this.page.evaluate(([id, content]) => (window as unknown as TauriWindow).__fakeTauri?.run(id, content), [
      this.downloading.channel, { message, index: this.downloading.index++ },
    ] as const)
  }

  // ---------------------------------------------------------------- commands

  async answer(name: string, args: Args): Promise<{ value?: unknown; failure?: unknown } | Buffer> {
    this.commands.push({ name, args })
    switch (name) {
      case 'fetch_provider': return this.fetchProvider(args.url as string)
      case 'open_stream': return { value: this.open(args.request as DesktopStreamRequest) }
      case 'stream_status': return this.status(args.sessionId as string)
      case 'close_stream':
        if (this.session?.id === args.sessionId) this.session = null
        return {}
      case 'open_in_vlc': return this.vlc === 'works' ? {} : failure('vlc_not_found')
      case 'get_ffmpeg_status': return { value: this.ffmpeg }
      case 'ensure_ffmpeg':
        if (this.ffmpeg.available) return {}
        Object.assign(this.ffmpeg, { phase: 'preparing', error: null, downloadedBytes: 0, totalBytes: 0 })
        return new Promise((settle) => { this.installing = { settle } })
      case 'window_set_fullscreen':
        this.isFullscreen = args.value as boolean
        return {}
      case 'window_is_fullscreen': return { value: this.isFullscreen }
      case 'window_minimize':
      case 'window_toggle_maximize':
      case 'open_external_url':
      case 'plugin:resources|close': return {}
      case 'plugin:window|destroy':
        this.isClosed = true
        return {}
      case 'plugin:updater|check':
        return { value: this.update && { rid: 1, currentVersion: '2.0.0', version: this.update.version, body: this.update.body, rawJson: {} } }
      case 'plugin:updater|download': {
        const channel = Number(String(args.onEvent).replace('__CHANNEL__:', ''))
        return new Promise((settle) => { this.downloading = { channel, index: 0, settle } })
      }
      case 'plugin:updater|install':
        if (this.update?.install === 'hangs') return new Promise(() => {})
        return this.update?.install === 'fails' ? { failure: 'the installer did not start' } : {}
      case 'plugin:process|restart':
        this.hasRestarted = true
        return {}
      default: throw new Error(`Unknown command: ${name}`)
    }
  }

  private async fetchProvider(url: string) {
    const response = await fetch(url).catch(() => null)
    if (!response) return failure('unreachable')
    if (!response.ok) return failure('http', response.status)
    return response.arrayBuffer().then((bytes) => Buffer.from(bytes), () => failure('unreachable'))
  }

  private open(request: DesktopStreamRequest): DesktopStream {
    this.opened.push(request)
    const id = `session-${this.opened.length}`
    // One session at a time, as in the real application.
    this.session = { id, request, behaviour: this.stream, openedAt: Date.now() }
    return { sessionId: id, playUrl: `${this.origin}/s/${id}` }
  }

  private status(id: string): { value: DesktopStreamStatus } | { failure: Failure } {
    if (this.session?.id !== id) return failure('cancelled')
    const { request, behaviour, openedAt } = this.session
    const { answer, delayMs = 0, durationSec = 2_700, audioTracks = [{ index: 1, codec: 'aac', language: 'fre' }] } = behaviour
    const empty = { durationSec: null, startOffsetSec: null, audioTracks: [], error: null }
    if (answer === 'refused') return { value: { ...empty, phase: 'failed', error: { code: 'http', status: 403 } } }
    if (answer === 'unsupported') return { value: { ...empty, phase: 'failed', error: { code: 'unsupported' } } }
    if (answer === 'silent' || Date.now() - openedAt < delayMs / 2) return { value: { ...empty, phase: 'opening' } }
    const length = request.kind === 'live' ? null : durationSec
    return { value: { phase: 'streaming', durationSec: length, startOffsetSec: request.startAt, audioTracks, error: null } }
  }

  /** The address given to the video element. */
  async serveStream(id: string, req: IncomingMessage, res: ServerResponse) {
    const session = this.session
    if (session?.id !== id) return void res.writeHead(404).end()
    const { answer, delayMs = 0 } = session.behaviour
    if (answer === 'silent') return
    if (answer === 'refused' || answer === 'unsupported') return void res.writeHead(502).end()
    const wait = session.openedAt + delayMs - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))

    const clip = CLIPS[answer]
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
    const from = range ? Number(range[1]) : 0
    const to = range?.[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'video/webm',
      'Content-Length': to - from + 1,
      'Accept-Ranges': 'bytes',
      ...(range ? { 'Content-Range': `bytes ${from}-${to}/${clip.length}` } : {}),
    }).end(clip.subarray(from, to + 1))
  }
}

/** Call it before the first `page.goto()`. The servers stop with the page. */
export async function openFakeDesktop(page: Page): Promise<FakeDesktop> {
  const server = createServer(async (req, res) => {
    // The page is served from another port.
    res.setHeader('Access-Control-Allow-Origin', '*')
    const stream = /^\/s\/([\w-]+)$/.exec(req.url ?? '')
    if (stream) return desktop.serveStream(stream[1], req, res)
    const command = /^\/invoke\/(.+)$/.exec(req.url ?? '')
    if (!command) return res.writeHead(404).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const answer = await desktop.answer(decodeURIComponent(command[1]), JSON.parse(body) as Args)
    if (Buffer.isBuffer(answer)) res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(answer)
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const desktop = new FakeDesktop(page, origin)
  page.on('close', () => {
    server.close()
    server.closeAllConnections()
  })
  await page.addInitScript(installBridge, origin)
  // Chromium no longer knows where a page answered by the test comes from, and asks before it may reach this machine.
  await page.context().grantPermissions(['local-network-access'])
  await page.route((url) => url.pathname === '/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': POLICY } })
  })
  return desktop
}
