import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountData, CatalogSection, HistoryEntry, SavedMedia } from '@/contracts'
import { cleanFolderName, emptyData } from './account-data'
import { FakeBrowser } from './test-support'

const PASSWORD = 'S3cret!pass'
const xtream = { kind: 'xtream', server: 'http://tv.example:8080', username: 'marie', password: PASSWORD } as const
const playlist = { kind: 'm3u', url: `http://tv.example/get.php?username=marie&password=${PASSWORD}` } as const
const remembered = { remember: true }
const once = { remember: false }

let browser: FakeBrowser
beforeEach(() => { browser = new FakeBrowser() })
const start = () => browser.open().storage

function movie(id: number | string, extra: object = {}): SavedMedia {
  return { key: `movie:${id}`, kind: 'movie', id: String(id), title: `Film ${id}`, ...extra }
}
function withFavorites(...favorites: SavedMedia[]): AccountData {
  return { ...emptyData(), favorites }
}
function played(media: SavedMedia, updatedAt: number, position = 60): HistoryEntry {
  return { key: media.key, media, position, duration: 6000, finished: false, updatedAt }
}
const favoriteKeys = (data: AccountData) => data.favorites.map((item) => item.key)
const catalog = (): CatalogSection => ({
  kind: 'live', items: [{ id: 'a', kind: 'live', title: 'A', categoryId: '1', url: `http://x/${PASSWORD}` }],
  categories: [], orderByName: new Uint32Array([0]), fetchedAt: 1,
})

describe('accounts', () => {
  it('finds the same Xtream account again, and only that one', () => {
    const storage = start()
    const account = storage.saveAccount(xtream, remembered)
    const same = storage.saveAccount({ ...xtream, server: ' HTTPS://TV.example:8080/ ', password: 'neuf', label: 'Salon' }, remembered)
    expect(same).toEqual({ ...account, server: 'https://tv.example:8080', password: 'neuf', label: 'Salon' })
    expect(storage.saveAccount({ ...xtream, username: 'paul' }, remembered).id).not.toBe(account.id)
    expect(storage.saveAccount({ ...xtream, server: 'tv.example' }, remembered).id).not.toBe(account.id)
    expect(storage.listAccounts()).toHaveLength(3)
  })

  it('finds a playlist again after a sign-out, without mixing the customers of one provider', () => {
    const storage = start()
    const account = storage.saveAccount(playlist, remembered)
    storage.saveData(account.id, withFavorites(movie(1)))
    storage.forgetSecrets(account.id)
    expect(storage.listAccounts()).toEqual([{ id: account.id, kind: 'm3u', label: 'Ma playlist', origin: 'http://tv.example', remember: true, createdAt: account.createdAt }])

    expect(storage.saveAccount({ kind: 'm3u', url: 'http://tv.example/get.php?username=paul&password=x' }, remembered).id).not.toBe(account.id)
    expect(storage.findAccount({ kind: 'm3u', url: 'https://tv.example/get.php?username=marie&password=autre' })?.id).toBe(account.id)
    expect(storage.findAccount({ kind: 'm3u', url: 'http://tv.example/get.php?username=luc&password=x' })).toBeNull()
    const again = storage.saveAccount({ kind: 'm3u', url: 'http://tv.example/get.php?username=marie&password=neuf' }, remembered)
    expect(again.id).toBe(account.id)
    expect(favoriteKeys(storage.loadData(again.id))).toEqual(['movie:1'])
  })

  it('keeps the id and the data when the server or the password changes', () => {
    const storage = start()
    const account = storage.saveAccount(xtream, remembered)
    storage.saveData(account.id, withFavorites(movie(1)))
    const moved = storage.updateAccount(account.id, { server: 'nouveau.example', password: 'neuf' })
    expect(moved).toMatchObject({ id: account.id, server: 'http://nouveau.example', label: 'nouveau.example', password: 'neuf' })
    expect(favoriteKeys(start().loadData(account.id))).toEqual(['movie:1'])
  })

  it('refuses an unusable address', () => {
    const storage = start()
    for (const server of ['', 'ftp://tv.example', 'http://', 'http://marie:secret@tv.example']) {
      expect(() => storage.saveAccount({ ...xtream, server }, remembered), server).toThrow('invalid_url')
    }
    expect(() => storage.updateAccount('absent', {})).toThrow('unknown')
    expect(storage.listAccounts()).toEqual([])
  })

  it('erases an account with its data and catalog, and ignores a late write', async () => {
    const { storage, catalogs } = browser.open()
    const account = storage.saveAccount(xtream, remembered)
    storage.setActiveAccount(account.id)
    storage.saveData(account.id, withFavorites(movie(1)))
    await catalogs.write(account.id, catalog())
    await storage.deleteAccount(account.id)
    expect(storage.saveData(account.id, withFavorites(movie(1)))).toBe(false)
    expect(await catalogs.write(account.id, catalog())).toBe(false)
    expect(storage.getActiveAccount()).toBeNull()
    expect(browser.dump()).not.toContain('Film 1')
    expect(browser.dump()).not.toContain('marie')
  })
})

describe('private sign-in', () => {
  it('survives a reload and disappears with the tab', async () => {
    const { storage, catalogs } = browser.open()
    const account = storage.saveAccount(xtream, once)
    storage.setActiveAccount(account.id)
    storage.saveData(account.id, withFavorites(movie(1)))
    expect(await catalogs.write(account.id, catalog())).toBe(false)
    expect(browser.local.dump()).not.toContain('marie')

    const reloaded = start()
    expect(reloaded.getActiveAccount()).toEqual(account)
    expect(favoriteKeys(reloaded.loadData(account.id))).toEqual(['movie:1'])
    browser.closeTab()
    expect(start().listAccounts()).toEqual([])
  })

  it('moves to the disk when the user finally asks to stay signed in', () => {
    const storage = start()
    const account = storage.saveAccount(xtream, once)
    storage.setActiveAccount(account.id)
    storage.saveData(account.id, withFavorites(movie(1)))
    storage.saveAccount(xtream, remembered)
    browser.closeTab()
    const later = start()
    expect(later.getActiveAccount()).toMatchObject({ id: account.id, remember: true, password: PASSWORD })
    expect(favoriteKeys(later.loadData(account.id))).toEqual(['movie:1'])
  })

  it('takes the password of a known account off the disk, never its favorites', async () => {
    const { storage, catalogs } = browser.open()
    const account = storage.saveAccount(playlist, remembered)
    storage.setActiveAccount(account.id)
    storage.saveData(account.id, withFavorites(movie(1)))
    expect(await catalogs.write(account.id, catalog())).toBe(true)

    expect(storage.saveAccount(playlist, once)).toMatchObject({ id: account.id, remember: false })
    expect(await catalogs.read(account.id)).toBeNull()
    expect(storage.getActiveAccount()).toMatchObject({ id: account.id, url: playlist.url })
    expect(browser.local.dump()).not.toContain(PASSWORD)

    browser.closeTab()
    const later = start()
    expect(later.getActiveAccount()).toBeNull()
    expect(later.listAccounts()).toHaveLength(1)
    expect(favoriteKeys(later.loadData(account.id))).toEqual(['movie:1'])
  })
})

describe('account data', () => {
  it('never stores an address or a field it does not know', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    storage.saveData(id, withFavorites(
      movie(1, { url: `http://tv.example/movie/marie/${PASSWORD}/1.mkv`, streamUrl: 'http://x', poster: `http://tv.example/i?p=${encodeURIComponent(PASSWORD)}` }),
      movie(2, { poster: 'javascript:alert(1)' }), movie(3, { poster: 'https://img.example/3.jpg' }),
    ))
    expect(storage.loadData(id).favorites).toEqual([movie(1), movie(2), movie(3, { poster: 'https://img.example/3.jpg' })])
  })

  it('reads around damaged entries', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    browser.local.setItem(`zkplayer.data.${id}`, JSON.stringify({
      favorites: [movie(1), null, { kind: 'episode', id: '1', title: 'Sans série' }, { ...movie(2), key: 'live:99' }, movie(1)],
      folders: [{ id: 'a', name: 'A', items: 'x' }, { id: 'b', name: 3 }], history: { a: 1 },
      watched: { 'movie:1': { position: -5, duration: 'x', finished: 1, updatedAt: 3 }, 'movie:2': null, 'toString': {} },
    }))
    const data = storage.loadData(id)
    expect(favoriteKeys(data)).toEqual(['movie:1', 'movie:2'])
    expect(data.folders).toEqual([{ id: 'a', name: 'A', items: [], createdAt: 0, updatedAt: 0 }])
    expect(data.history).toEqual([])
    expect(data.watched).toEqual({ 'movie:1': { position: 0, duration: 0, finished: false, updatedAt: 3 } })
    browser.local.setItem(`zkplayer.data.${id}`, '{"favorites":[')
    expect(storage.loadData(id)).toEqual(emptyData())
  })

  it('keeps the newest entries within the limits', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    storage.loadData(id)
    const range = (length: number) => Array.from({ length }, (_, index) => index)
    storage.saveData(id, {
      ...emptyData(),
      favorites: range(1_010).map((index) => movie(index)),
      history: range(210).map((index) => played(movie(index), index)),
      watched: Object.fromEntries(range(5_010).map((index) => [`movie:${index}`, { position: 1, duration: 2, finished: false, updatedAt: index }])),
    })
    const data = storage.loadData(id)
    expect(data.favorites).toHaveLength(1_000)
    expect(data.history).toHaveLength(200)
    expect(data.history[0].key).toBe('movie:209')
    expect(Object.keys(data.watched)).toHaveLength(5_000)
    expect(data.watched).not.toHaveProperty(['movie:9'])
    expect(cleanFolderName(`  ${'é'.repeat(80)} `)).toHaveLength(60)
  })

  it('never throws on a full or blocked storage, and reports it', () => {
    const { storage, onStorageProblem } = browser.open()
    const problem = vi.fn()
    const stop = onStorageProblem(problem)
    const account = storage.saveAccount(xtream, remembered)
    browser.local.quota = 10
    expect(storage.saveData(account.id, withFavorites(movie(1)))).toBe(false)
    expect(storage.savePreferences(storage.loadPreferences())).toBe(false)
    expect(problem).toHaveBeenLastCalledWith({ target: 'data', reason: 'full' })
    expect(favoriteKeys(storage.loadData(account.id))).toEqual(['movie:1'])

    browser.local.beforeChange = () => { throw new DOMException('denied', 'SecurityError') }
    browser.local.getItem = () => { throw new DOMException('denied', 'SecurityError') }
    const blocked = browser.open().storage
    const other = blocked.saveAccount(xtream, remembered)
    blocked.setActiveAccount(other.id)
    blocked.forgetSecrets(other.id)
    expect(blocked.getActiveAccount()).toMatchObject({ username: 'marie' })
    stop()
    problem.mockClear()
    expect(storage.saveData(account.id, emptyData())).toBe(false)
    expect(problem).not.toHaveBeenCalled()
  })
})

describe('preferences', () => {
  it('replaces each invalid field by its default', () => {
    const storage = start()
    const defaults = storage.loadPreferences()
    browser.local.setItem('zkplayer.prefs', JSON.stringify({ layout: 'list', speed: 3, volume: 4, seekStep: 30, sort: { movie: 'recent', live: 'x' } }))
    expect(storage.loadPreferences()).toEqual({ ...defaults, layout: 'list', seekStep: 30, sort: { ...defaults.sort, movie: 'recent' } })
  })
})

describe('export and import', () => {
  it('writes no secret and restores everything on another computer', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    const data: AccountData = {
      ...withFavorites(movie(1)),
      folders: [{ id: 'f', name: 'Soirée', items: [movie(2)], createdAt: 1, updatedAt: 2 }],
      history: [played(movie(3), 9)],
      watched: { 'movie:3': { position: 60, duration: 6000, finished: false, updatedAt: 9 } },
      hiddenCategories: { live: ['4'], movie: [], series: [] },
    }
    storage.saveData(id, data)
    const file = storage.exportData(id)
    for (const secret of [PASSWORD, 'marie', 'tv.example']) expect(file).not.toContain(secret)

    browser = new FakeBrowser()
    const other = start()
    const account = other.saveAccount(xtream, remembered)
    expect(other.importData(account.id, file)).toEqual(data)
    expect(other.importData(account.id, file)).toEqual(data)
  })

  it('leaves out the pictures that give the server or the login away', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    const at = (index: number, poster: string) => ({ ...movie(index), poster })
    storage.saveData(id, withFavorites(
      at(1, 'http://tv.example:8080/images/1.jpg'),
      at(2, 'https://pictures.example/marie/2.jpg'),
      at(3, 'https://pictures.example/3.jpg'),
    ))
    const file = storage.exportData(id)
    for (const identifier of ['tv.example', 'marie']) expect(file).not.toContain(identifier)
    expect(JSON.parse(file).data.favorites).toEqual([movie(1), movie(2), at(3, 'https://pictures.example/3.jpg')])
    expect(storage.loadData(id).favorites[0]).toHaveProperty('poster')
  })

  it('merges with what is already there, the most recent playback winning', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    const folder = (folderId: string, ...items: SavedMedia[]) => ({ id: folderId, name: 'Soirée', items, createdAt: 1, updatedAt: 1 })
    storage.saveData(id, { ...withFavorites(movie(1)), folders: [folder('a', movie(1))], history: [played(movie(1), 5, 50), played(movie(2), 9, 90)] })
    const file = JSON.stringify({
      app: 'zkplayer', schema: 2,
      data: { ...withFavorites(movie(2), movie(1)), folders: [folder('b', movie(2))], history: [played(movie(1), 7, 70), played(movie(2), 8, 80)] },
    })
    const merged = storage.importData(id, file)
    expect(favoriteKeys(merged)).toEqual(['movie:1', 'movie:2'])
    expect(merged.folders).toMatchObject([{ id: 'a', items: [{ key: 'movie:1' }, { key: 'movie:2' }] }])
    expect(merged.history.map((entry) => entry.position)).toEqual([90, 70])
  })

  it('refuses a file that is not an export, or larger than 5 MB', () => {
    const storage = start()
    const { id } = storage.saveAccount(xtream, remembered)
    for (const text of ['', '[]', '{"app":"zkplayer"}', '{"app":"other","schema":2,"data":{}}', `{"app":"zkplayer","schema":2,"data":{},"x":"${'é'.repeat(3_000_000)}"}`]) {
      expect(() => storage.importData(id, text)).toThrow('unknown')
    }
  })
})
