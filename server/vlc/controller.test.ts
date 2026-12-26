import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VlcPlayRequest, VlcSession } from '../../src/contracts/vlc'
import { FakeVlc, type FakeVlcOptions } from '../testing/fake-vlc'
import { createVlcController } from './controller.mjs'

const VLC_PATH = join(tmpdir(), 'VideoLAN', 'vlc.exe')

const request = (count = 3, patch: Partial<VlcPlayRequest> = {}): VlcPlayRequest => ({
  scope: 'account-1',
  kind: 'vod',
  queue: Array.from({ length: count }, (_, i) => ({
    key: `episode:1:${i + 1}`,
    url: `http://tv.example/series/u/p/${i + 1}.mkv?a=x%26y`,
    title: `Épisode ${i + 1}`,
  })),
  startAt: 0,
  options: { hardwareDecoding: true, networkCachingMs: 1500 },
  ...patch,
})
const film = (startAt = 0): VlcPlayRequest => request(1, {
  startAt,
  queue: [{ key: 'movie:9', url: 'http://tv.example/movie/9.mkv', title: 'Film' }],
})

let root: string
let controller: ReturnType<typeof createVlcController>

function setup(options: FakeVlcOptions = {}, locate: () => Promise<{ path: string; version: string | null } | null> = async () => ({ path: VLC_PATH, version: '3.0.24' })) {
  const vlc = new FakeVlc(options)
  controller = createVlcController({ spawn: vlc.spawn, fetch: vlc.fetch, locate, tempRoot: root })
  return vlc
}
const seconds = (count: number) => vi.advanceTimersByTimeAsync(count * 1000)
const positions = (session: VlcSession | null) => Object.fromEntries(session?.positions.map(({ key, position }) => [key, position]) ?? [])
async function status() {
  const session = await controller.status()
  if (!session) throw new Error('no session')
  return session
}
/** `actual` lags by one polling interval at most. */
function expectAbout(actual: number, expected: number) {
  expect(actual).toBeGreaterThanOrEqual(expected - 3)
  expect(actual).toBeLessThanOrEqual(expected)
}

beforeEach(() => {
  vi.useFakeTimers()
  root = mkdtempSync(join(tmpdir(), 'zk-controller-'))
})
afterEach(() => {
  controller.dispose()
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

describe('starting VLC', () => {
  it('uses this exact command line', async () => {
    const vlc = setup()
    await controller.play(request())
    const { command, args, options } = vlc.launches[0]
    expect(command).toBe(VLC_PATH)
    expect(args).toEqual([
      '--no-one-instance',
      // Left on in the settings of the user, they would break the queue.
      '--no-repeat',
      '--no-loop',
      '--no-random',
      '--extraintf=http',
      '--http-host=127.0.0.1',
      expect.stringMatching(/^--http-port=\d+$/),
      expect.stringMatching(/^--http-password=[0-9a-f]{32}$/),
      expect.stringMatching(/\.m3u$/),
    ])
    expect(dirname(dirname(args.at(-1)!))).toBe(root)
    // Detached, so that VLC survives the server.
    expect(options).toEqual({ detached: true, stdio: 'ignore', windowsHide: false, cwd: dirname(VLC_PATH) })
  })

  it('turns hardware decoding off on request, which needs another VLC when one is open', async () => {
    const vlc = setup()
    await controller.play(request())
    await seconds(5)
    await controller.play(request(1, { options: { hardwareDecoding: false, networkCachingMs: 600 } }))
    expect(vlc.launches[1].args.at(-2)).toBe('--avcodec-hw=none')
    expect(vlc.launches[1].args).toHaveLength(vlc.launches[0].args.length + 1)
    expect(vlc.processes.map((process) => process.exited)).toEqual([true, false])
  })

  it('reports a missing VLC and a failed launch', async () => {
    setup({}, async () => null)
    expect(await controller.check()).toEqual({ installed: false, version: null })
    await expect(controller.play(request())).rejects.toMatchObject({ code: 'vlc_not_found' })
    controller.dispose()

    setup({ spawnError: 'EACCES' })
    expect(await controller.check()).toEqual({ installed: true, version: '3.0.24' })
    await expect(controller.play(request())).rejects.toMatchObject({ code: 'vlc_failed' })
    controller.dispose()

    setup()
    await expect(controller.play(request(0))).rejects.toMatchObject({ code: 'vlc_failed' })
    expect(await controller.status()).toBeNull()
  })
})

describe('following playback', () => {
  it('opens at the requested position, then follows it', async () => {
    setup()
    const { session, previous } = await controller.play(request(1, { startAt: 300 }))
    expect(session).toMatchObject({ scope: 'account-1', kind: 'vod', phase: 'opening', tracked: true, currentKey: 'episode:1:1', position: 300, hasNext: false, positions: [] })
    expect(previous).toBeNull()

    await seconds(61)
    const playing = await status()
    expect(playing).toMatchObject({ id: session.id, phase: 'playing', tracked: true, duration: 1000 })
    expectAbout(playing.position, 360)
    expect(playing.positions).toEqual([{ key: 'episode:1:1', position: playing.position, duration: 1000, updatedAt: playing.updatedAt }])
  })

  it('chains the queue unattended and keeps the position of every episode', async () => {
    const vlc = setup()
    await controller.play(request(3))
    await seconds(500)
    expect((await status()).hasNext).toBe(true)
    await seconds(1600)
    const session = await status()
    expect(session).toMatchObject({ phase: 'playing', currentKey: 'episode:1:3', hasNext: false })
    expect(positions(session)).toEqual({ 'episode:1:1': 1000, 'episode:1:2': 1000, 'episode:1:3': session.position })
    expectAbout(session.position, 97)
    expect(vlc.launches).toHaveLength(1)
  })

  it('ends after the last episode without losing its position', async () => {
    setup()
    await controller.play(request(1))
    await seconds(1010)
    expect(await status()).toMatchObject({ phase: 'ended', position: 1000, duration: 1000 })
    expect(positions(await status())).toEqual({ 'episode:1:1': 1000 })
  })

  it('closes, position kept, when the user stops in VLC, and follows again if they resume', async () => {
    const vlc = setup()
    await controller.play(request(2))
    await seconds(200)
    vlc.last.handle('/requests/status.json?command=pl_stop', auth(vlc))
    await seconds(5)
    const stopped = await status()
    expect(stopped.phase).toBe('closed')
    expectAbout(stopped.position, 200)
    expect(positions(stopped)).toEqual({ 'episode:1:1': stopped.position })

    vlc.last.handle('/requests/status.json?command=pl_pause', auth(vlc))
    vlc.last.userSeek(400)
    await seconds(10)
    expect(await status()).toMatchObject({ phase: 'playing' })
    expectAbout((await status()).position, 410)
  })

  it('fails on a dead stream', async () => {
    setup({ dead: [film().queue[0].url] })
    await controller.play(film(120))
    await seconds(6)
    expect(await status()).toMatchObject({ phase: 'failed', position: 120, positions: [] })
  })

  it('fails on the dead last episode, and keeps the one that was watched', async () => {
    setup({ dead: [request().queue[1].url] })
    await controller.play(request(2))
    await seconds(1010)
    const session = await status()
    expect(session).toMatchObject({ phase: 'failed', currentKey: 'episode:1:2' })
    expect(positions(session)).toEqual({ 'episode:1:1': 1000 })
  })

  it('fails when nothing moves for 20 seconds, then recovers if the stream wakes up', async () => {
    setup({ openingMs: 30_000 })
    await controller.play(film())
    await seconds(19)
    expect((await status()).phase).toBe('opening')
    await seconds(2)
    expect((await status()).phase).toBe('failed')
    await seconds(20)
    expect((await status()).phase).toBe('playing')
  })

  it('ignores the short stop between two entries', async () => {
    const vlc = setup()
    await controller.play(request(2))
    await seconds(100)
    // Exactly one reading falls within these 2 seconds.
    vlc.last.forced = { state: 'stopped', time: 0, length: 0 }
    await seconds(2)
    expect((await status()).phase).toBe('playing')
    vlc.last.forced = {}
    await seconds(4)
    expect((await status()).phase).toBe('playing')
  })

  it('never replaces a known position by zero', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(100)
    vlc.last.forced = { time: 0, length: 0 }
    await seconds(10)
    const session = await status()
    expect(session).toMatchObject({ phase: 'playing', duration: 1000 })
    expectAbout(session.position, 100)
    expect(positions(session)).toEqual({ 'movie:9': session.position })
  })

  it('keeps a finished video finished while VLC repeats it', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(500)
    vlc.last.repeat = true
    await seconds(700)
    const repeating = await status()
    expect(repeating.phase).toBe('playing')
    expectAbout(repeating.position, 198)
    expect(positions(repeating)['movie:9']).toBeGreaterThanOrEqual(990)

    // An explicit order wins, and so does the position once VLC no longer repeats.
    await controller.command({ type: 'seek', position: 300 })
    await seconds(10)
    expectAbout(positions(await status())['movie:9'], 310)
  })

  it('keeps every episode finished when VLC starts the queue again', async () => {
    const vlc = setup()
    await controller.play(request(2))
    vlc.last.loop = true
    await seconds(2100)
    const session = await status()
    expect(session).toMatchObject({ phase: 'playing', currentKey: 'episode:1:1' })
    expect(session.position).toBeLessThan(110)
    expect(positions(session)).toEqual({ 'episode:1:1': 1000, 'episode:1:2': 1000 })

    vlc.last.loop = false
    await seconds(10)
    expect(positions(await status())['episode:1:1']).toBeLessThan(120)
  })

  it('drops a reading that describes the previous playback', async () => {
    const vlc = setup()
    controller.dispose()
    let answered = 0
    let holdAt = Infinity
    let release = () => {}
    controller = createVlcController({
      spawn: vlc.spawn,
      locate: async () => ({ path: VLC_PATH, version: null }),
      tempRoot: root,
      fetch: async (input, init) => {
        const response = await vlc.fetch(input, init)
        if (++answered === holdAt) await new Promise<void>((resolve) => { release = resolve })
        return response
      },
    })
    await controller.play(film())
    await seconds(500)
    // The last of the three requests of the next reading.
    holdAt = answered + 3
    await seconds(2)
    await controller.play(film())
    release()
    await seconds(0.1)
    expect(await status()).toMatchObject({ phase: 'opening', position: 0, positions: [] })
  })

  it('never gives the position of a foreign file to our episode', async () => {
    const vlc = setup()
    await controller.play(request(1))
    await seconds(100)
    vlc.last.userOpens('file:///C:/autre.mkv')
    vlc.last.userSeek(900)
    await seconds(10)
    const session = await status()
    expect(session.phase).toBe('closed')
    expectAbout(session.position, 100)
  })

  it('never credits an episode with the position of its neighbour', async () => {
    const vlc = setup()
    controller.dispose()
    let skipAfterStatus = false
    controller = createVlcController({
      spawn: vlc.spawn,
      locate: async () => ({ path: VLC_PATH, version: null }),
      tempRoot: root,
      fetch: async (input, init) => {
        const response = await vlc.fetch(input, init)
        if (skipAfterStatus && String(input).endsWith('/status.json')) {
          skipAfterStatus = false
          vlc.last.handle('/requests/status.json?command=pl_next', auth(vlc))
        }
        return response
      },
    })
    await controller.play(request(2))
    await seconds(500)
    skipAfterStatus = true
    // Looks at every moment: the next reading would hide the mistake.
    for (let i = 0; i < 50; i++) {
      await seconds(0.1)
      expect(positions(await status())['episode:1:2'] ?? 0).toBeLessThan(6)
    }
    const session = await status()
    expect(session.currentKey).toBe('episode:1:2')
    expect(positions(session)['episode:1:1']).toBeGreaterThan(490)
  })

  it('checks the position asked while the video was still opening', async () => {
    const vlc = setup({ openingMs: 3000, ignoresStartTime: true })
    await controller.play(film())
    await seconds(1)
    expect(await controller.command({ type: 'seek', position: 400 })).toMatchObject({ phase: 'opening', position: 400 })
    vlc.last.userSeek(0)
    await seconds(20)
    expect(vlc.last.commands).toEqual(['seek 400', 'seek 400'])
    expect((await status()).position).toBeGreaterThanOrEqual(400)
  })

  it('follows a live channel, which has no duration and no end', async () => {
    setup({ duration: 0 })
    await controller.play(request(1, { kind: 'live', startAt: 50 }))
    expect((await status()).position).toBe(0)
    await seconds(500)
    expect(await status()).toMatchObject({ kind: 'live', phase: 'playing', duration: 0 })
  })
})

describe('closing VLC', () => {
  it('closes and keeps the last position', async () => {
    const vlc = setup()
    await controller.play(request(2))
    await seconds(100)
    vlc.last.exit()
    const session = await status()
    expect(session.phase).toBe('closed')
    expectAbout(session.position, 100)
    await seconds(60)
    expect(await status()).toEqual(session)
  })

  it('fails when VLC exits before playing', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(0.3)
    vlc.last.exit(1)
    expect((await status()).phase).toBe('failed')
  })

  it('starts another VLC for the next playback', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(100)
    vlc.last.exit()
    const { previous } = await controller.play(request())
    expect(previous?.phase).toBe('closed')
    expect(vlc.launches).toHaveLength(2)
  })
})

describe('when the position cannot be read', () => {
  it('says so after 8 seconds, never before, and reports the end of the process', async () => {
    const vlc = setup({ startupMs: Infinity })
    await controller.play(film(120))
    await seconds(7)
    expect(await status()).toMatchObject({ phase: 'opening', tracked: true })
    await seconds(2)
    expect(await status()).toMatchObject({ phase: 'playing', tracked: false, position: 0, duration: 0, positions: [] })
    await seconds(60)
    expect((await status()).phase).toBe('playing')
    vlc.last.exit()
    expect((await status()).phase).toBe('closed')
  })

  it('tracks again as soon as VLC answers, and has kept the positions meanwhile', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(100)
    vlc.last.hung = true
    await seconds(15)
    const lost = await status()
    expect(lost).toMatchObject({ phase: 'playing', tracked: false })
    expectAbout(positions(lost)['movie:9'], 100)
    vlc.last.hung = false
    await seconds(5)
    expect((await status()).tracked).toBe(true)
    expectAbout((await status()).position, 120)
  })

  it('can still stop, but reports the commands VLC did not receive', async () => {
    const vlc = setup({ startupMs: Infinity })
    await controller.play(film())
    await seconds(10)
    await expect(controller.command({ type: 'toggle' })).rejects.toMatchObject({ code: 'vlc_failed' })
    expect(await controller.command({ type: 'stop' })).toMatchObject({ phase: 'closed' })
    expect(vlc.last.killed).toBe(true)
  })
})

describe('playing something else', () => {
  it('reuses the open VLC and returns the up-to-date previous session', async () => {
    const vlc = setup()
    const first = await controller.play(request(3))
    await seconds(100.9)
    const { session, previous } = await controller.play(film(500))
    expect(vlc.launches).toHaveLength(1)
    expect(vlc.last.commands).toEqual(['pl_empty', 'in_play'])
    expect(vlc.last.entries.map((entry) => entry.uri)).toEqual([film().queue[0].url])
    expect(previous).toMatchObject({ id: first.session.id, phase: 'playing', position: 99 })
    expect(session).toMatchObject({ phase: 'opening', currentKey: 'movie:9', position: 500, positions: [] })
    await seconds(30)
    expectAbout((await status()).position, 529)
  })

  it('replaces a VLC that does not answer within 2 seconds', async () => {
    const vlc = setup()
    await controller.play(request())
    await seconds(30)
    vlc.last.hung = true
    const playing = controller.play(film())
    await seconds(1.9)
    expect(vlc.launches).toHaveLength(1)
    await seconds(0.2)
    await playing
    expect(vlc.launches).toHaveLength(2)
    expect(vlc.processes[0].killed).toBe(true)
    await seconds(30)
    expect(await status()).toMatchObject({ phase: 'playing', currentKey: 'movie:9' })
  })

  it('starts a single VLC for two quick clicks', async () => {
    const vlc = setup()
    const clicks = [controller.play(request()), controller.play(film())]
    const first = await clicks[0]
    // The first VLC has not opened its HTTP interface yet: the second click waits for it.
    await seconds(3)
    const second = await clicks[1]
    expect(vlc.launches).toHaveLength(1)
    expect(second.previous?.id).toBe(first.session.id)
    await seconds(5)
    expect(await status()).toMatchObject({ phase: 'playing', currentKey: 'movie:9' })
  })
})

describe('start position', () => {
  it('sends one seek when VLC did not apply it, and does not save the wrong position', async () => {
    const vlc = setup({ ignoresStartTime: true })
    await controller.play(film(600))
    await seconds(5)
    expect(await status()).toMatchObject({ phase: 'playing', position: 600, positions: [] })
    await seconds(10)
    expect(vlc.last.commands).toEqual(['seek 600'])
    expect((await status()).position).toBeGreaterThanOrEqual(600)
    vlc.last.userSeek(10)
    await seconds(20)
    expect(vlc.last.commands).toEqual(['seek 600'])
    expectAbout((await status()).position, 30)
  })

  it('leaves playback alone when VLC applied it', async () => {
    const vlc = setup()
    await controller.play(film(600))
    await seconds(30)
    expect(vlc.last.commands).toEqual([])
  })
})

describe('commands', () => {
  it('has nothing to command without a session', async () => {
    setup()
    expect(await controller.command({ type: 'toggle' })).toBeNull()
  })

  it('pauses, resumes, seeks and moves to the next episode', async () => {
    const vlc = setup()
    await controller.play(request(2))
    await seconds(50)
    expect(await controller.command({ type: 'toggle' })).toMatchObject({ phase: 'paused' })
    await seconds(60)
    expect((await status()).phase).toBe('paused')
    expectAbout((await status()).position, 50)
    expect(await controller.command({ type: 'toggle' })).toMatchObject({ phase: 'playing' })

    expect(await controller.command({ type: 'seek', position: 700.4 })).toMatchObject({ position: 700 })
    expect(await controller.command({ type: 'seek', position: 5000 })).toMatchObject({ position: 1000 })
    expect(await controller.command({ type: 'seek', position: 700 })).toMatchObject({ position: 700 })

    expect(await controller.command({ type: 'next' })).toMatchObject({ phase: 'opening', currentKey: 'episode:1:2', position: 0, hasNext: false })
    await seconds(10)
    const session = await status()
    expect(session).toMatchObject({ phase: 'playing', currentKey: 'episode:1:2' })
    expect(positions(session)['episode:1:1']).toBe(700)
    expect(vlc.last.commands).toEqual(['pl_pause', 'pl_pause', 'seek 700', 'seek 1000', 'seek 700', 'pl_next'])
  })

  it('closes on stop and stays closed', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(50)
    const stopped = await controller.command({ type: 'stop' })
    expect(stopped?.phase).toBe('closed')
    expectAbout(stopped?.position ?? 0, 50)
    await seconds(30)
    expect(await status()).toMatchObject({ phase: 'closed', position: stopped?.position })
    expect(vlc.last.exited).toBe(false)
    expect(await controller.command({ type: 'toggle' })).toMatchObject({ phase: 'closed' })
    expect(vlc.last.commands).toEqual(['pl_stop'])
  })
})

describe('dispose', () => {
  it('leaves VLC open, stops asking and removes the playlist', async () => {
    const vlc = setup()
    await controller.play(film())
    await seconds(5)
    controller.dispose()
    expect(await controller.status()).toBeNull()
    expect(vlc.last.exited).toBe(false)
    expect(existsSync(dirname(vlc.launches[0].args.at(-1)!))).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

function auth(vlc: FakeVlc) {
  return `Basic ${Buffer.from(`:${vlc.last.password}`).toString('base64')}`
}
