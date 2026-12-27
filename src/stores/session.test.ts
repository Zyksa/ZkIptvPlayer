import { createPinia, setActivePinia } from 'pinia'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, type AccountDraft, type CatalogStore, type Platform, type SessionStore } from '@/contracts'
import { errorMessage } from '@/domain/messages'
import { startTestPlatform, type TestPlatform } from '@/provider/test-support'
import type { LocalStorage } from '@/storage'
import { FakeBrowser } from '@/storage/test-support'
import { fakeWorkerClass } from '@/workers/test-support'

const environment = vi.hoisted(() => ({ platform: null as unknown, storage: null as unknown }))
vi.mock('@/platform', () => ({ getPlatform: () => environment.platform }))
vi.mock('@/storage', async (original) => ({ ...await original<object>(), getStorage: () => environment.storage }))

import { useCatalogStore } from './catalog'
import { rememberQueue } from './play-queues'
import { useSessionStore } from './session'

let app: TestPlatform
let browser: FakeBrowser
let session: SessionStore
let catalog: CatalogStore
let FakeWorker: ReturnType<typeof fakeWorkerClass>

/** A new page in the same browser. */
function openPage() {
  useCatalogStore().close()
  setActivePinia(createPinia())
  environment.storage = browser.open()
  session = useSessionStore()
  catalog = useCatalogStore()
}
const storage = () => (environment.storage as LocalStorage).storage
const settled = () => vi.waitFor(() => {
  for (const state of Object.values(catalog.sections)) {
    expect(state.status).not.toBe('loading')
    expect(state.refreshing).toBe(false)
  }
}, { timeout: 10_000 })
const kept = (count: number) => vi.waitFor(() => expect(browser.catalogs.values.size).toBe(count), { timeout: 5_000 })
const fail = (username: string, failure: Parameters<TestPlatform['provider']['setFailure']>[1]) => app.provider.setFailure(username, failure)
const count = (kind: 'live' | 'movie' | 'series') => catalog.sections[kind].data?.items.length
const later = () => new Promise((resolve) => setTimeout(resolve, 50))

/** Signs in, waits for the whole catalog to be kept, and closes the page. */
async function signInOnce(draft: AccountDraft) {
  await session.start()
  expect(await session.signIn(draft, { remember: true })).toBe(true)
  await settled()
  await kept(3)
  openPage()
}
function age(hours: number) {
  for (const value of browser.catalogs.values.values()) (value as { fetchedAt: number }).fetchedAt -= hours * 3_600_000
}

beforeAll(async () => { app = await startTestPlatform({ slowMs: 400 }) })
afterAll(() => app.close())
beforeEach(() => {
  browser = new FakeBrowser()
  FakeWorker = fakeWorkerClass(browser.catalogs)
  vi.stubGlobal('Worker', FakeWorker)
  environment.platform = app.platform
  setActivePinia(createPinia())
  openPage()
})
afterEach(() => useCatalogStore().close())

describe('sign-in messages', () => {
  it.each<[string, () => AccountDraft, string, string]>([
    ['wrong password', () => app.xtream('demo', 'wrong'), 'bad_credentials', 'Identifiant ou mot de passe incorrect.'],
    ['refused account', () => app.xtream('badpassword'), 'bad_credentials', 'Identifiant ou mot de passe incorrect.'],
    ['refused playlist (HTTP 403)', () => app.playlist('expired'), 'bad_credentials', 'Identifiant ou mot de passe incorrect.'],
    ['expired', () => app.xtream('expired'), 'expired', 'Votre abonnement a expiré. Contactez votre fournisseur.'],
    ['disabled', () => app.xtream('disabled'), 'disabled', 'Ce compte est désactivé. Contactez votre fournisseur.'],
    ['web page', () => app.xtream('html'), 'not_iptv', 'Cette adresse ne correspond pas à un serveur IPTV.'],
    ['offline', () => app.xtream('offline'), 'unreachable', "Le serveur ne répond pas. Vérifiez l'adresse, le port et votre connexion."],
    ['cut playlist', () => app.playlist('cut'), 'unreachable', "Le serveur ne répond pas. Vérifiez l'adresse, le port et votre connexion."],
    ['HTTP 500', () => app.xtream('error500'), 'http', 'Le serveur a renvoyé une erreur. Réessayez dans quelques minutes.'],
    ['empty playlist', () => app.playlist('empty'), 'empty_playlist', 'Cette playlist est vide ou illisible.'],
    ['playlist that is a web page', () => app.playlist('html'), 'empty_playlist', 'Cette playlist est vide ou illisible.'],
    ['bad address', () => ({ ...app.xtream('demo'), server: 'bonjour' }), 'invalid_url', "Cette adresse n'est pas valide."],
    ['bad playlist address', () => ({ kind: 'm3u', url: 'bonjour' }), 'invalid_url', "Cette adresse n'est pas valide."],
  ])('%s', async (_, draft, code, message) => {
    await session.start()
    expect(await session.signIn(draft(), { remember: true })).toBe(false)
    expect(session).toMatchObject({ phase: 'signed_out', account: null, accounts: [] })
    expect(session.error?.code).toBe(code)
    expect(errorMessage(session.error)).toBe(message)
    expect(storage().listAccounts()).toEqual([])
    expect(FakeWorker.running).toBe(0)
  })

  it('timeout', async () => {
    const platform: Partial<Platform> = { fetchBytes: () => Promise.reject(new AppError('timeout')) }
    environment.platform = platform
    expect(await session.signIn(app.xtream('demo'), { remember: true })).toBe(false)
    expect(errorMessage(session.error)).toBe("Le serveur ne répond pas. Vérifiez l'adresse, le port et votre connexion.")
  })
})

describe('sign-in', () => {
  it('opens an Xtream account and loads the three sections', async () => {
    await session.start()
    expect(session.phase).toBe('signed_out')
    const work = session.signIn(app.xtream('demo-in'), { remember: true })
    expect(session.phase).toBe('connecting')
    expect(await work).toBe(true)
    expect(session).toMatchObject({ phase: 'ready', error: null, status: { status: 'active', maxConnections: 2 } })
    await settled()
    expect([count('live'), count('movie'), count('series')]).toEqual([3_200, 6_500, 1_800])
    await kept(3)
  })

  it('opens a playlist with a single download', async () => {
    expect(await session.signIn(app.playlist('demo-in'), { remember: true })).toBe(true)
    expect(catalog.sections.movie.status).toBe('ready')
    await later()
    expect(app.actions('demo-in').filter((action) => action === 'playlist')).toHaveLength(1)
    await kept(3)
  })

  it('leaves no trace of a private sign-in', async () => {
    await session.signIn(app.playlist('demo-private'), { remember: false })
    await settled()
    await later()
    expect(browser.catalogs.values.size).toBe(0)
    expect(browser.local.dump()).not.toContain('playlist/demo-private')
  })

  it('is really interrupted by cancel()', async () => {
    const work = session.signIn(app.xtream('silent'), { remember: true })
    await later()
    session.cancel()
    expect(await work).toBe(false)
    expect(session).toMatchObject({ phase: 'signed_out', error: null })
  })

  it('only keeps the last of two attempts', async () => {
    const first = session.signIn(app.xtream('slow.account-1'), { remember: true })
    await later()
    const second = session.signIn(app.xtream('demo-2'), { remember: true })
    expect([await first, await second]).toEqual([false, true])
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(session.accounts).toHaveLength(1)
    expect(session.account).toMatchObject({ username: 'demo-2' })
  })

  it('keeps the open account when another one cannot be added', async () => {
    await session.signIn(app.xtream('demo-kept'), { remember: true })
    await settled()
    expect(await session.signIn(app.xtream('expired'), { remember: true })).toBe(false)
    expect(session).toMatchObject({ phase: 'ready', account: { username: 'demo-kept' }, error: { code: 'expired' } })
    expect(count('movie')).toBe(6_500)
    session.cancel()
    expect(session.error).toBeNull()
  })
})

describe('next start', () => {
  it('shows the kept catalog without downloading it again', async () => {
    await signInOnce(app.xtream('demo-next'))
    const before = app.actions('demo-next').length
    await session.start()
    expect(session.phase).toBe('ready')
    expect(count('movie')).toBe(6_500)
    await vi.waitFor(() => expect(session.status?.status).toBe('active'))
    await later()
    expect(app.actions('demo-next').slice(before)).toEqual(['account'])
  })

  it('keeps an old catalog on screen when the server is down, and updates it when it is back', async () => {
    await signInOnce(app.xtream('demo-down'))
    age(13)
    fail('demo-down', 'offline')
    await session.start()
    expect(session.phase).toBe('ready')
    await vi.waitFor(() => expect(catalog.sections.series.error?.code).toBe('unreachable'))
    await settled()
    expect(session).toMatchObject({ phase: 'ready', error: { code: 'unreachable' } })
    expect([count('live'), count('movie'), count('series')]).toEqual([3_200, 6_500, 1_800])
    expect(catalog.sections.movie.status).toBe('ready')

    fail('demo-down', null)
    await session.retry()
    expect(session.error).toBeNull()
    expect(catalog.sections.movie.error).toBeNull()
    expect(Date.now() - catalog.sections.movie.data!.fetchedAt).toBeLessThan(10_000)
  })

  it('offers to try again when nothing was kept and the server is down', async () => {
    await signInOnce(app.xtream('demo-nothing'))
    browser.catalogs.values.clear()
    fail('demo-nothing', 'offline')
    await session.start()
    expect(session).toMatchObject({ phase: 'signed_out', error: { code: 'unreachable' }, account: { username: 'demo-nothing', password: 'zk-secret' } })
    fail('demo-nothing', null)
    await session.retry()
    expect(session).toMatchObject({ phase: 'ready', error: null })
  })

  it('goes back to the form, filled in, when the password no longer works', async () => {
    await signInOnce(app.xtream('demo-changed'))
    storage().updateAccount(storage().listAccounts()[0].id, { kind: 'xtream', password: 'old' })
    await session.start()
    await vi.waitFor(() => expect(session.phase).toBe('signed_out'))
    expect(session).toMatchObject({ error: { code: 'bad_credentials' }, account: { username: 'demo-changed' } })
    expect(count('movie')).toBeUndefined()

    const { id } = session.account!
    expect(await session.editConnection(app.xtream('demo-changed'))).toBe(true)
    expect(session).toMatchObject({ phase: 'ready', account: { id } })
  })

  it.each([401, 403])('keeps the catalog on screen when the server only answers HTTP %i', async (status) => {
    await signInOnce(app.xtream(`demo-http${status}`))
    environment.platform = { ...app.platform, fetchBytes: () => Promise.reject(new AppError('http', '', status)) }
    await session.start()
    await vi.waitFor(() => expect(session.error?.code).toBe('http'))
    expect(session.phase).toBe('ready')
    expect(count('movie')).toBe(6_500)
  })

  it('opens a remembered playlist link as a playlist, never through the API', async () => {
    const { id } = storage().saveAccount(app.link('demo-v1'), { remember: true })
    storage().setActiveAccount(id)
    await session.start()
    expect(session).toMatchObject({ phase: 'ready', account: { kind: 'm3u', id } })
    expect(new Set(app.actions('demo-v1'))).toEqual(new Set(['playlist']))
  })
})

describe('several accounts', () => {
  it('never shows what arrives late for the previous account', async () => {
    await session.signIn(app.xtream('slow.get_vod_streams-a'), { remember: true })
    await vi.waitFor(() => expect(count('live')).toBe(3_200))
    expect(await session.signIn(app.xtream('empty-b'), { remember: true })).toBe(true)
    await settled()
    await new Promise((resolve) => setTimeout(resolve, 700))
    expect([count('live'), count('movie'), count('series')]).toEqual([0, 0, 0])
    const { id } = session.account!
    const other = session.accounts.find((account) => account.id !== id)!
    await vi.waitFor(() => expect(browser.catalogs.values.has(`${id}/series`)).toBe(true))
    expect(browser.catalogs.values.has(`${other.id}/movie`)).toBe(false)
    expect(FakeWorker.running).toBe(1)
  })

  it('switches, signs out and removes', async () => {
    await session.signIn(app.xtream('demo-a'), { remember: true })
    const first = session.account!
    await session.signIn(app.playlist('demo-b'), { remember: true })
    const second = session.account!
    expect(await session.switchTo(first.id)).toBe(true)
    expect(session.account).toEqual(first)
    await settled()

    await session.signOut({ eraseData: false })
    expect(session).toMatchObject({ phase: 'signed_out', account: null, status: null, error: null })
    expect(count('movie')).toBeUndefined()
    expect(session.accounts).toHaveLength(2)
    expect(session.accounts.find(({ id }) => id === first.id)).not.toHaveProperty('password')
    expect(await session.switchTo(first.id)).toBe(false)
    expect(session).toMatchObject({ phase: 'signed_out', account: { username: 'demo-a' }, error: null })

    expect(await session.switchTo(second.id)).toBe(true)
    await session.removeAccount(first.id)
    expect(session.accounts.map(({ id }) => id)).toEqual([second.id])
    await session.signOut({ eraseData: true })
    expect(session.accounts).toEqual([])
    await later()
    expect(browser.catalogs.values.size).toBe(0)
  })
})

describe('forgetting an account', () => {
  it.each(['signOut', 'removeAccount'] as const)('%s also forgets what was handed to VLC', async (way) => {
    vi.stubGlobal('window', { localStorage: browser.local, sessionStorage: browser.session })
    await session.signIn(app.playlist('demo-queue'), { remember: true })
    const { id } = session.account!
    rememberQueue(id, [{ key: 'movie:1', kind: 'movie', id: '1', title: 'Titre regardé' }])
    if (way === 'removeAccount') await session.signIn(app.playlist('demo-queue2'), { remember: true })
    expect(browser.local.dump()).toContain('Titre regardé')
    await (way === 'signOut' ? session.signOut({ eraseData: true }) : session.removeAccount(id))
    expect(browser.local.dump()).not.toContain('Titre regardé')
    vi.unstubAllGlobals()
  })
})

describe('editing the connection', () => {
  it('does not open the account again when it is signed out during the save', async () => {
    await session.signIn(app.playlist('demo-late'), { remember: true })
    await kept(3)
    const { catalogs } = environment.storage as LocalStorage
    const remove = catalogs.delete
    const waiting: (() => void)[] = []
    const isRemoving = new Promise<void>((started) => {
      catalogs.delete = async (id) => {
        started()
        await new Promise<void>((resolve) => { waiting.push(resolve) })
        return remove(id)
      }
    })
    const work = session.editConnection({ kind: 'm3u', url: `${app.provider.url}/playlist/demo-late2.m3u?token=t2` })
    await isRemoving
    const out = session.signOut({ eraseData: false })
    for (const release of waiting) release()
    expect(await work).toBe(false)
    await out
    expect(session).toMatchObject({ phase: 'signed_out', account: null })
    expect(count('movie')).toBeUndefined()
    expect(FakeWorker.running).toBe(0)
  })

  it('keeps the account and its catalog when the new connection fails', async () => {
    await session.signIn(app.xtream('demo-edit'), { remember: true })
    await settled()
    const before = session.account
    expect(await session.editConnection(app.xtream('demo-edit', 'wrong'))).toBe(false)
    expect(session).toMatchObject({ phase: 'ready', account: before, error: { code: 'bad_credentials' } })
    expect(count('movie')).toBe(6_500)
  })

  it('replaces the catalog under the same id', async () => {
    await session.signIn(app.playlist('demo-edit'), { remember: true })
    const { id } = session.account!
    const favorites = [{ key: 'movie:1', kind: 'movie' as const, id: '1', title: 'Heat' }]
    storage().saveData(id, { ...storage().loadData(id), favorites })
    await kept(3)
    expect(await session.editConnection({ kind: 'm3u', url: `${app.provider.url}/playlist/demo-edit2.m3u?token=t2` })).toBe(true)
    expect(session.account).toMatchObject({ id, url: expect.stringContaining('demo-edit2') })
    expect(storage().loadData(id).favorites).toEqual(favorites)
    await vi.waitFor(() => {
      expect(JSON.stringify(browser.catalogs.values.get(`${id}/movie`))).toContain('token=t2')
    })
    expect(JSON.stringify([...browser.catalogs.values])).not.toContain('token=t1')
  })
})
