import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VlcPlayRequest } from '../../src/contracts/vlc'
import { createPlaylistStore, formatPlaylist, removeStalePlaylists, toVlcUrl } from './playlist.mjs'

const request = (patch: Partial<VlcPlayRequest> = {}): VlcPlayRequest => ({
  scope: 'account-1',
  kind: 'vod',
  queue: [
    { key: 'episode:1:1', url: 'http://tv.example/series/u/p/1.mkv?a=b%26c&t=1', title: 'Épisode 1' },
    { key: 'episode:1:2', url: 'http://tv.example/series/u/p/2.mkv', title: 'Épisode 2' },
  ],
  startAt: 1800.7,
  options: { hardwareDecoding: true, networkCachingMs: 1500 },
  ...patch,
})

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'zk test é ')) })
afterEach(() => {
  vi.useRealTimers()
  rmSync(root, { recursive: true, force: true })
})

describe('formatPlaylist', () => {
  it('starts the first entry only at the requested position', () => {
    expect(formatPlaylist(request())).toBe([
      '#EXTM3U',
      '#EXTINF:-1,Épisode 1',
      '#EXTVLCOPT:start-time=1800',
      '#EXTVLCOPT:network-caching=1500',
      'http://tv.example/series/u/p/1.mkv?a=b%26c&t=1',
      '#EXTINF:-1,Épisode 2',
      '#EXTVLCOPT:network-caching=1500',
      'http://tv.example/series/u/p/2.mkv',
      '',
    ].join('\n'))
  })

  it('never gives a start position to a live channel', () => {
    expect(formatPlaylist(request({ kind: 'live' }))).not.toContain('start-time')
  })

  it('keeps a hostile title on its own line, without the separators VLC reads as an artist', () => {
    const [item] = request().queue
    const text = formatPlaylist(request({
      startAt: 0,
      queue: [{ ...item, title: 'Dune - Partie 2, VF\r\n#EXTVLCOPT:sout=file\u0085x\u2028y' }],
    }))
    expect(text.split('\n')).toHaveLength(5)
    expect(text.split('\n')[1]).toBe('#EXTINF:-1,Dune – Partie 2‚ VF #EXTVLCOPT:sout=file x y')
  })
})

describe('toVlcUrl', () => {
  it('leaves a clean address alone, so it can be compared with the one VLC reports', () => {
    const url = 'http://tv.example:8080/a/b.ts?user=a%26b&t=1#x'
    expect(toVlcUrl(url)).toBe(url)
  })

  it('encodes what VLC would otherwise rewrite', () => {
    expect(toVlcUrl('http://tv.example/a|b?c={d}')).toBe('http://tv.example/a%7Cb?c=%7Bd%7D')
    expect(toVlcUrl('http://tv.example/100%/a%20b')).toBe('http://tv.example/100%25/a%20b')
  })
})

describe('createPlaylistStore', () => {
  it('writes into a private folder and removes the file after 30 seconds', async () => {
    vi.useFakeTimers()
    const store = createPlaylistStore({ root })
    const file = await store.write(request())
    expect(dirname(dirname(file))).toBe(root)
    expect(readFileSync(file, 'utf8')).toBe(formatPlaylist(request()))
    if (process.platform !== 'win32') {
      expect(statSync(dirname(file)).mode & 0o777).toBe(0o700)
      expect(statSync(file).mode & 0o777).toBe(0o600)
    }
    vi.advanceTimersByTime(29_000)
    expect(existsSync(file)).toBe(true)
    vi.advanceTimersByTime(1_000)
    expect(existsSync(file)).toBe(false)
    store.dispose()
  })

  it('removes its folder on dispose, and works again afterwards', async () => {
    const store = createPlaylistStore({ root })
    await store.write(request())
    store.dispose()
    expect(readdirSync(root)).toEqual([])
    expect(existsSync(await store.write(request()))).toBe(true)
    store.dispose()
  })
})

describe('a playlist held by another program, such as an antivirus', () => {
  // Opened without the right to delete it: only Windows has such a lock.
  it.runIf(process.platform === 'win32')('is removed later, and never stops the server', async () => {
    const store = createPlaylistStore({ root })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const file = await store.write(request())
    const release = await lock(file)
    expect(() => vi.advanceTimersByTime(30_000)).not.toThrow()
    expect(existsSync(file)).toBe(true)
    expect(() => store.dispose()).not.toThrow()

    const second = await store.write(request())
    const releaseSecond = await lock(second)
    vi.advanceTimersByTime(30_000)
    expect(existsSync(second)).toBe(true)
    await releaseSecond()
    vi.advanceTimersByTime(30_000)
    expect(existsSync(second)).toBe(false)
    await release()
    store.dispose()
  }, 30_000)

  async function lock(file: string) {
    const script = `$f = [IO.File]::Open('${file.replaceAll("'", "''")}', 'Open', 'Read', 'Read'); 'held'; [void][Console]::In.ReadLine(); $f.Close()`
    const powershell = join(process.env.SystemRoot!, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    // Encoded: the folder name holds characters outside the code page of the console.
    const holder = spawn(powershell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    await once(holder.stdout, 'data')
    return async () => {
      holder.stdin.end('\n')
      await once(holder, 'exit')
    }
  }
})

describe('removeStalePlaylists', () => {
  it('removes what dead servers left, and keeps the folder of a running one', async () => {
    const store = createPlaylistStore({ root })
    const live = dirname(await store.write(request()))
    // Above the highest process id of every supported system.
    mkdirSync(join(root, 'zkplayer-web-99999999-abcdef'))
    mkdirSync(join(root, 'zkplayer-web'))
    mkdirSync(join(root, 'zkplayer-notes'))
    await removeStalePlaylists(root)
    expect(readdirSync(root).sort()).toEqual([basename(live), 'zkplayer-notes'].sort())
    store.dispose()
  })
})
