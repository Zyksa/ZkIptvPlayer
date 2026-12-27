import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, type Account, type AccountDraft, type SavedMedia } from '@/contracts'
import { fakeWorkerClass } from '@/workers/test-support'
import { FakeCatalogs } from '@/storage/test-support'
import { connect } from './connect'
import { resolveStreamUrl } from './index'
import { createLimiter } from './limiter'
import { startTestPlatform, type TestPlatform } from './test-support'
import { fetchSection, fetchShortEpg, findServer } from './xtream'

let app: TestPlatform
beforeAll(async () => {
  vi.stubGlobal('Worker', fakeWorkerClass(new FakeCatalogs()))
  app = await startTestPlatform()
})
afterEach(() => { vi.useRealTimers() })
afterAll(() => app.close())

const base = { id: 'a', label: 'A', remember: true, createdAt: 1 }
const xtreamAccount: Account = { ...base, kind: 'xtream', server: 'http://tv.example:8080/sub', username: 'jean/é', password: 'a b?' }
const media = (kind: SavedMedia['kind'], id: string, ext?: string): SavedMedia => ({ key: `${kind}:${id}`, kind, id, title: 'T', ...(ext ? { ext } : {}) })

describe('stream addresses', () => {
  it('builds the address of an Xtream content', () => {
    const user = 'http://tv.example:8080/sub/{}/jean%2F%C3%A9/a%20b%3F/'
    expect(resolveStreamUrl(xtreamAccount, media('live', '1', 'm3u8'))).toBe(`${user.replace('{}', 'live')}1.ts`)
    expect(resolveStreamUrl(xtreamAccount, media('movie', '2', 'mkv'))).toBe(`${user.replace('{}', 'movie')}2.mkv`)
    expect(resolveStreamUrl(xtreamAccount, media('movie', '2', '../x'))).toBe(`${user.replace('{}', 'movie')}2.mp4`)
    expect(resolveStreamUrl(xtreamAccount, media('episode', '3', 'avi'))).toBe(`${user.replace('{}', 'series')}3.avi`)
  })

  it('needs a password, or an entry that is still in the playlist', () => {
    const signedOut: Account = { ...base, kind: 'xtream', server: 'http://a', username: 'u' }
    expect(() => resolveStreamUrl(signedOut, media('live', '1'))).toThrow(expect.objectContaining({ code: 'bad_credentials' }))
    const m3u: Account = { ...base, kind: 'm3u', url: 'http://a/l.m3u', origin: 'http://a' }
    expect(() => resolveStreamUrl(m3u, media('live', '1'))).toThrow(expect.objectContaining({ code: 'not_in_playlist' }))
    expect(resolveStreamUrl(m3u, media('live', '1'), { id: '1', kind: 'live', title: 'T', categoryId: '', url: 'rtmp://a/1' })).toBe('rtmp://a/1')
  })
})

describe('server address without a scheme', () => {
  const answer = (data: unknown) => new TextEncoder().encode(JSON.stringify(data)).buffer as ArrayBuffer
  const accepted = answer({ user_info: { auth: 1, status: 'Active' } })
  const access = { server: 'tv.example', username: 'u', password: 'p' }
  const find = (fetchBytes: (url: string, options?: { signal?: AbortSignal }) => Promise<ArrayBuffer>, signal = new AbortController().signal) =>
    findServer(fetchBytes, access, signal)

  it('prefers https, and keeps http when only http works', async () => {
    expect((await find(async () => accepted)).server).toBe('https://tv.example')
    const onlyHttp = async (url: string) => {
      if (url.startsWith('https:')) throw new AppError('unreachable')
      return accepted
    }
    expect((await find(onlyHttp)).server).toBe('http://tv.example')
  })

  it('gives https five seconds', async () => {
    const asked: string[] = []
    const startedAt = performance.now()
    const { server } = await find((url, options) => {
      asked.push(new URL(url).protocol)
      if (url.startsWith('http:')) return Promise.resolve(accepted)
      return new Promise((_, reject) => options?.signal?.addEventListener('abort', () => reject(new AppError('cancelled'))))
    })
    expect([server, asked]).toEqual(['http://tv.example', ['https:', 'http:']])
    expect(performance.now() - startedAt).toBeGreaterThan(4_900)
  }, 8_000)

  it('does not ask twice for a refused account, and keeps the most telling error', async () => {
    const refused = vi.fn(async () => answer({ user_info: { auth: 0 } }))
    await expect(find(refused)).rejects.toMatchObject({ code: 'bad_credentials' })
    expect(refused).toHaveBeenCalledTimes(1)
    await expect(find(async (url) => {
      if (url.startsWith('http:')) throw new AppError('unreachable')
      return new TextEncoder().encode('<html>').buffer as ArrayBuffer
    })).rejects.toMatchObject({ code: 'not_iptv' })
  })
})

describe('choice between API and playlist', () => {
  const open = async (draft: AccountDraft, accounts: Account[] = [], findAccount: (draft: AccountDraft) => Account | null = () => null) => {
    const { draft: verified, playlist } = await connect(app.platform.fetchBytes, draft, { accounts, findAccount, signal: new AbortController().signal })
    playlist?.worker.dispose()
    return verified
  }
  const playlistAccount = (username: string, url: string | undefined = app.link(username).url): Account =>
    ({ ...base, kind: 'm3u', origin: app.provider.url, url })

  it('opens a provider link with the API first', async () => {
    expect(await open(app.link('demo-link'))).toMatchObject({ kind: 'xtream', server: app.provider.url, username: 'demo-link' })
    expect(app.actions('demo-link')).toEqual(['account'])
  })

  it('falls back to the playlist when the API is closed', async () => {
    expect(await open(app.link('error500.account-link'))).toEqual({ ...app.link('error500.account-link') })
    expect(await open(app.xtream('html.account-typed'))).toMatchObject({ kind: 'm3u' })
    expect(app.actions('html.account-typed')).toEqual(['account', 'playlist'])
  })

  it('does not fall back for a refused account or a dead server', async () => {
    for (const [username, code] of [['badpassword-l', 'bad_credentials'], ['expired-l', 'expired'], ['offline-l', 'unreachable']]) {
      await expect(open(app.link(username))).rejects.toMatchObject({ code })
      expect(app.actions(username)).toEqual(['account'])
    }
  })

  it('reopens a remembered playlist, signed out or not', async () => {
    expect(await open(app.link('demo-known'), [playlistAccount('demo-known')])).toMatchObject({ kind: 'm3u' })
    const typed = await open(app.xtream('demo-known'), [playlistAccount('demo-known')])
    expect(typed).toEqual({ kind: 'm3u', url: app.link('demo-known').url })
    const signedOut: Account = { ...base, kind: 'm3u', origin: app.provider.url }
    const withoutScheme = { ...app.xtream('demo-known'), server: app.provider.url.replace('http://', '') }
    const findSignedOut = (draft: AccountDraft) => (draft.kind === 'm3u' && draft.url.includes('username=demo-known&') ? signedOut : null)
    expect(await open(withoutScheme, [signedOut], findSignedOut)).toMatchObject({ kind: 'm3u' })
    expect(app.actions('demo-known')).toEqual(['playlist', 'playlist', 'playlist'])

    expect(await open(app.link('demo-other'), [playlistAccount('demo-known')])).toMatchObject({ kind: 'xtream' })
    // Another subscription of the same provider.
    expect(await open(app.link('demo-third'), [signedOut], findSignedOut)).toMatchObject({ kind: 'xtream' })
  })
})

describe('remembered playlist with its credentials in the path', () => {
  it('is opened again with the new password in the same place', async () => {
    const asked: string[] = []
    const fetchBytes = async (url: string) => {
      asked.push(url)
      return new TextEncoder().encode('#EXTM3U\n#EXTINF:-1,Le Phare\nhttp://tv.example/a.mp4\n').buffer as ArrayBuffer
    }
    const known: Account = { ...base, kind: 'm3u', origin: 'http://tv.example', url: 'http://tv.example/playlist/marie/ancien/m3u_plus' }
    const draft: AccountDraft = { kind: 'xtream', server: 'tv.example', username: 'marie', password: 'a/b' }
    const { playlist } = await connect(fetchBytes, draft, { accounts: [known], findAccount: () => null, signal: new AbortController().signal })
    playlist?.worker.dispose()
    expect(asked).toEqual(['http://tv.example/playlist/marie/a%2Fb/m3u_plus'])
  })
})

describe('lists', () => {
  const access = { server: 'http://tv.example', username: 'u', password: 'p' }
  const streams = new ArrayBuffer(3)
  const fetchLists = (error: AppError, signal = new AbortController().signal) => fetchSection(async (url) => {
    if (url.includes('categories')) throw error
    return streams
  }, access, 'movie', signal)

  it('do without their folders when only these fail', async () => {
    expect(await fetchLists(new AppError('http', '', 500))).toEqual({ categories: null, streams })
    await expect(fetchLists(new AppError('bad_credentials'))).rejects.toMatchObject({ code: 'bad_credentials' })
    await expect(fetchLists(new AppError('cancelled'), AbortSignal.abort())).rejects.toMatchObject({ code: 'cancelled' })
  })
})

describe('TV guide', () => {
  it('reads titles encoded in base64', async () => {
    const access = { server: app.provider.url, username: 'demo-epg', password: 'zk-secret' }
    const [now, next] = await fetchShortEpg(app.platform.fetchBytes, access, '1')
    expect([now.title, next.title]).toEqual(['Le journal de l’été', 'Météo'])
    expect(now.endsAt).toBe(next.startsAt)
  })
})

describe('limiter', () => {
  it('never runs more than its maximum, in the wanted order', async () => {
    for (const [newestFirst, expected] of [[false, [1, 2, 3, 4, 5]], [true, [1, 2, 5, 4, 3]]] as const) {
      const limit = createLimiter(2, { newestFirst })
      const started: number[] = []
      let running = 0
      await Promise.all([1, 2, 3, 4, 5].map((id) => limit(async () => {
        started.push(id)
        expect(++running).toBeLessThanOrEqual(2)
        await new Promise((resolve) => setTimeout(resolve, 5))
        running--
        if (id === 1) throw new Error('a failure frees its slot')
      }).catch(() => undefined)))
      expect(started).toEqual(expected)
    }
  })
})
