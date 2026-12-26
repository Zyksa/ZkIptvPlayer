// VLC as the controller sees it: a process, and the HTTP interface of VLC 3.0
// answering with the shapes recorded from a real one. Never starts a process.
//
// The answers come through the injected `fetch`, or through real sockets with
// `sockets: true`. Time comes from Date.now(), so fake timers drive it.

import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { fileURLToPath } from 'node:url'

interface Entry { id: number; uri: string; name: string; startTime: number }
interface Launch { command: string; args: string[]; options: unknown }

export interface FakeVlcOptions {
  /** Seconds. 0 for a live channel. */
  duration?: number
  /** Before the HTTP interface answers. Infinity: it never does. */
  startupMs?: number
  /** Before a stream starts to play. */
  openingMs?: number
  /** Streams that never open: VLC gives up after 2 seconds. */
  dead?: string[]
  /** An old VLC that skips `start-time`. */
  ignoresStartTime?: boolean
  spawnError?: string
  sockets?: boolean
}

export class FakeVlcProcess extends EventEmitter {
  readonly pid = undefined
  readonly port: number
  readonly password: string
  readonly commands: string[] = []
  killed = false
  exited = false
  /** Accepts connections and never answers. */
  hung = false
  /** Replaces part of status.json, for the short-lived answers of a real VLC. */
  forced: { state?: string; time?: number; length?: number } = {}
  /** The user clicks "repeat one" or "repeat all" in the VLC window. */
  repeat = false
  loop = false
  entries: Entry[] = []
  server: Server | null = null

  private readonly startedAt = Date.now()
  private index = 0
  private state: 'playing' | 'paused' | 'stopped' = 'stopped'
  private time = 0
  private openingLeftMs = 0
  private syncedAt = Date.now()
  private lastId = 3

  constructor(private readonly vlc: FakeVlc, args: string[]) {
    super()
    const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? ''
    this.port = Number(option('http-port'))
    this.password = option('http-password')
    this.open(args.at(-1) ?? '')
  }

  unref() {}

  kill() {
    this.killed = true
    this.exit()
    return true
  }

  /** The user closes the window, or VLC crashes. */
  exit(code = 0) {
    if (this.exited) return
    this.exited = true
    this.server?.close()
    this.server?.closeAllConnections()
    this.emit('exit', code, null)
  }

  /** The user picks another moment in the VLC window. */
  userSeek(seconds: number) {
    this.sync()
    this.time = seconds
  }

  /** The user drops another file on the VLC window. */
  userOpens(uri: string) {
    this.entries = [{ id: ++this.lastId, uri, name: uri, startTime: 0 }]
    this.start(0)
  }

  get answering() {
    return !this.exited && Date.now() - this.startedAt >= this.vlc.options.startupMs
  }

  private open(file: string) {
    let name = ''
    let startTime = 0
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      if (line.startsWith('#EXTINF:')) name = line.slice(line.indexOf(',') + 1)
      else if (line.startsWith('#EXTVLCOPT:start-time=')) startTime = Number(line.split('=')[1])
      else if (line && !line.startsWith('#')) {
        this.entries.push({ id: ++this.lastId, uri: line, name, startTime })
        startTime = 0
      }
    }
    this.start(0)
  }

  private start(index: number) {
    this.index = index
    this.state = 'playing'
    this.time = this.vlc.options.ignoresStartTime ? 0 : this.entries[index].startTime
    this.openingLeftMs = this.isDead() ? 2_000 : this.vlc.options.openingMs
    this.syncedAt = Date.now()
  }

  private isDead() {
    return this.vlc.options.dead.includes(this.entries[this.index].uri)
  }

  private stop() {
    this.state = 'stopped'
    this.time = 0
    this.openingLeftMs = 0
  }

  private sync() {
    let elapsed = Date.now() - this.syncedAt
    this.syncedAt = Date.now()
    while (this.state === 'playing' && elapsed > 0) {
      const opening = Math.min(elapsed, this.openingLeftMs)
      this.openingLeftMs -= opening
      elapsed -= opening
      if (this.openingLeftMs > 0) return
      const { duration } = this.vlc.options
      const left = this.isDead() ? 0 : duration > 0 ? (duration - this.time) * 1000 : Infinity
      if (elapsed < left) {
        this.time += elapsed / 1000
        return
      }
      elapsed -= left
      if (this.repeat) this.start(this.index)
      else if (this.index < this.entries.length - 1) this.start(this.index + 1)
      else if (this.loop) this.start(0)
      else this.stop()
    }
  }

  private run(command: string, query: URLSearchParams) {
    this.commands.push(command === 'seek' ? `seek ${query.get('val')}` : command)
    if (command === 'pl_empty') {
      this.entries = []
      this.stop()
    } else if (command === 'in_play') {
      this.open(fileURLToPath(query.get('input') ?? ''))
    } else if (command === 'pl_pause') {
      if (this.state === 'stopped') this.start(this.index)
      else this.state = this.state === 'playing' ? 'paused' : 'playing'
    } else if (command === 'pl_next') {
      if (this.index < this.entries.length - 1) this.start(this.index + 1)
    } else if (command === 'pl_stop') {
      this.stop()
    } else if (command === 'seek') {
      this.time = Number(query.get('val'))
    }
  }

  /** @returns [status, body] */
  handle(path: string, authorization: string | null): [number, unknown] {
    if (authorization !== `Basic ${Buffer.from(`:${this.password}`).toString('base64')}`) return [401, null]
    const url = new URL(path, 'http://vlc')
    this.sync()
    const command = url.searchParams.get('command')
    if (command) this.run(command, url.searchParams)

    if (url.pathname === '/requests/playlist.json') {
      return [200, {
        type: 'node', id: '0', name: 'Undefined', ro: 'rw', children: [
          {
            type: 'node', id: '1', name: 'Playlist', ro: 'ro', children: this.entries.map((entry, index) => ({
              type: 'leaf', id: String(entry.id), uri: entry.uri, name: entry.name, ro: 'rw', duration: -1,
              ...(index === this.index ? { current: 'current' } : {}),
            })),
          },
          { type: 'node', id: '2', name: 'Media Library', ro: 'ro', children: [] },
        ],
      }]
    }
    if (url.pathname !== '/requests/status.json') return [404, null]
    const opening = this.openingLeftMs > 0
    const silent = opening || this.state === 'stopped'
    return [200, {
      state: this.state,
      time: silent ? 0 : Math.floor(this.time),
      length: silent ? 0 : this.vlc.options.duration,
      repeat: this.repeat,
      loop: this.loop,
      random: false,
      version: '3.0.24 Vetinari',
      ...this.forced,
    }]
  }
}

export class FakeVlc {
  readonly options: Required<Omit<FakeVlcOptions, 'spawnError'>> & Pick<FakeVlcOptions, 'spawnError'>
  readonly launches: Launch[] = []
  readonly processes: FakeVlcProcess[] = []

  constructor(options: FakeVlcOptions = {}) {
    this.options = { duration: 1000, startupMs: 600, openingMs: 1000, dead: [], ignoresStartTime: false, sockets: false, ...options }
  }

  get last() {
    return this.processes[this.processes.length - 1]
  }

  readonly spawn = (command: string, args: string[], options: unknown): FakeVlcProcess => {
    this.launches.push({ command, args, options })
    const child = new FakeVlcProcess(this, args)
    const { spawnError } = this.options
    if (spawnError) {
      process.nextTick(() => child.emit('error', Object.assign(new Error(spawnError), { code: spawnError })))
      return child
    }
    this.processes.push(child)
    if (this.options.sockets) {
      child.server = createServer((req, res) => {
        const [status, body] = child.handle(req.url ?? '/', req.headers.authorization ?? null)
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
      }).listen(child.port, '127.0.0.1')
    }
    process.nextTick(() => child.emit('spawn'))
    return child
  }

  readonly fetch = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input))
    const child = this.processes.find((candidate) => candidate.port === Number(url.port) && candidate.answering)
    if (!child) throw new TypeError('fetch failed')
    if (child.hung) {
      return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    }
    const [status, body] = child.handle(url.pathname + url.search, new Headers(init.headers).get('authorization'))
    return new Response(JSON.stringify(body), { status })
  }
}
