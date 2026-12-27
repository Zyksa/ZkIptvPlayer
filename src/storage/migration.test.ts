import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountData } from '@/contracts'
import { m3uItemId, m3uSeriesId } from '@/domain/ids'
import { FakeBrowser, saveV1, V1Provider, watchedV1 } from './test-support'
import type { LegacyGroup } from './v1-reader'

const PASSWORD = 'S3cret!pass'
const OTHER_PASSWORD = 'autre-mdp-42'
const alpha = new V1Provider('http://alpha.example:8080', 'marie', PASSWORD)
const beta = new V1Provider('http://beta.example', 'paul@mail.fr', OTHER_PASSWORD)

let browser: FakeBrowser
beforeEach(() => { browser = new FakeBrowser() })

const keys = (items: { key: string }[]) => items.map((item) => item.key)
const oldKeys = () => [...browser.local.values.keys()].filter((key) => key.startsWith('zkplayer_'))
const waiting = (): LegacyGroup[] => JSON.parse(browser.local.getItem('zkplayer.legacy') ?? '{"groups":[]}').groups

function open() {
  const opened = browser.open()
  const account = opened.storage.getActiveAccount()
  return { ...opened, account, data: account ? opened.storage.loadData(account.id) : null }
}

/** Two accounts mixed in the same lists, and a series of 200 episodes watched three times. */
function saveMixedAccounts() {
  const long = alpha.episodes(12, 'Les Marées', 200)
  const short = beta.episodes(12, 'Le Phare', 5)
  saveV1(browser.local, {
    auth_session: alpha.session(),
    favorites: [alpha.live(12, 'Info 24'), alpha.movie(12, 'Heat'), beta.movie(40, 'Ronin'), alpha.series(12, 'Les Marées'), beta.series(12, 'Le Phare')],
    continue_watching: [
      watchedV1(long[2], 600, 2700, 5000),
      watchedV1(beta.movie(40, 'Ronin'), 1200, 7200, 4500),
      watchedV1(long[1], 2690, 2700, 4000),
      watchedV1(short[0], 300, 2700, 3500),
      watchedV1(long[0], 2700, 2700, 3000),
      watchedV1(alpha.movie(12, 'Heat'), 900, 10_000, 2000),
      watchedV1(alpha.live(12, 'Info 24'), 50, 60, 1000),
    ],
    custom_folders_v1: [
      { id: 'soirees', name: 'Soirées', items: [beta.movie(41, 'Sneakers'), alpha.movie(77, 'Alien')], createdAt: 10, updatedAt: 20 },
      { id: 'vide', name: 'À trier', items: [], createdAt: 11, updatedAt: 11 },
    ],
    series_progress_v1: { 12: { mediaId: long[2].id, seasonNum: 1 }, 88: { mediaId: 'series_88_e8805', seasonNum: 5 } },
    settings: { hardwareAcceleration: false, bufferSizeMb: 128, autoPlayNextEpisode: false, seekStepSeconds: 10, dolbyDecodersEnabled: true, accelApi: 'nvdec' },
    m3u_cache: { timestamp: 1, data: {} },
  })
}

describe('migration of an Xtream session', () => {
  it('turns the session into the active account', () => {
    saveMixedAccounts()
    const { storage, account } = open()
    expect(storage.listAccounts()).toHaveLength(1)
    expect(account).toMatchObject({
      kind: 'xtream', server: 'http://alpha.example:8080', username: 'marie', password: PASSWORD, remember: true,
    })
  })

  it('gives each account its own data', () => {
    saveMixedAccounts()
    const { storage, data } = open()
    expect(keys(data!.favorites)).toEqual(['live:12', 'movie:12', 'series:12'])
    expect(data!.folders.map((folder) => [folder.name, keys(folder.items)])).toEqual([['Soirées', ['movie:77']], ['À trier', []]])
    expect(keys(data!.history)).toEqual(['series:12', 'movie:12', 'live:12', 'series:88'])

    const other = storage.saveAccount(
      { kind: 'xtream', server: 'beta.example', username: 'paul@mail.fr', password: 'nouveau' }, { remember: true },
    )
    const claimed = storage.loadData(other.id)
    expect(keys(claimed.favorites)).toEqual(['movie:40', 'series:12'])
    expect(claimed.favorites[1].title).toBe('Le Phare')
    expect(keys(claimed.history)).toEqual(['movie:40', 'series:12'])
    expect(claimed.history[1].media).toMatchObject({ key: 'episode:12:12001', seriesTitle: 'Le Phare' })
    expect(claimed.folders[0]).toMatchObject({ id: 'soirees', name: 'Soirées', items: [{ key: 'movie:41' }] })
    expect(storage.loadData(storage.getActiveAccount()!.id)).toEqual(data)
  })

  it('keeps one entry per series and one mark per episode', () => {
    saveMixedAccounts()
    const { data } = open()
    const entry = data!.history[0]
    expect(entry).toEqual({
      key: 'series:12',
      media: {
        key: 'episode:12:12003', kind: 'episode', id: '12003', title: 'Chapitre 3', ext: 'mp4',
        poster: 'https://image.tmdb.org/t/p/w600/s12.jpg', seriesId: '12', seriesTitle: 'Les Marées', season: 1, episode: 3,
      },
      position: 600, duration: 2700, finished: false, updatedAt: 5000,
    })
    expect(JSON.stringify(entry).length).toBeLessThan(1024)
    expect(data!.watched).toMatchObject({
      'episode:12:12001': { finished: true }, 'episode:12:12002': { position: 2690, finished: true },
      'episode:12:12003': { position: 600, finished: false }, 'movie:12': { position: 900, finished: false },
    })
  })

  it('keeps a progress record that has neither title nor date', () => {
    saveMixedAccounts()
    expect(open().data!.history.at(-1)).toMatchObject({
      key: 'series:88', media: { key: 'episode:88:8805', title: 'Saison 5', season: 5 }, position: 0, updatedAt: 0,
    })
  })

  it('follows the last started episode when it is more recent than the history', () => {
    const episodes = alpha.episodes(12, 'Les Marées', 30)
    saveV1(browser.local, {
      auth_session: alpha.session(),
      continue_watching: [watchedV1(episodes[3], 700, 2700, 5000)],
      series_progress_v1: { 12: { mediaId: episodes[11].id, seasonNum: 2 } },
    })
    const { data } = open()
    // Its title is found in the chain nested in the history entry.
    expect(data!.history).toMatchObject([{ media: { key: 'episode:12:12012', title: 'Chapitre 12', season: 2 }, position: 0, updatedAt: 5000 }])
    expect(data!.watched['episode:12:12004']).toMatchObject({ position: 700 })
  })

  it('moves on to the next episode when the last one is finished, and stays on the final one', () => {
    const episodes = alpha.episodes(12, 'Les Marées', 11)
    const saveLast = (index: number) => saveV1(browser.local, {
      auth_session: alpha.session(), continue_watching: [watchedV1(episodes[index], 2690, 2700, 5000)],
      series_progress_v1: { 12: { mediaId: episodes[index].id, seasonNum: 1 } },
    })
    saveLast(9)
    expect(open().data!.history).toMatchObject([{ media: { key: 'episode:12:12011', season: 2 }, position: 0, finished: false }])

    browser = new FakeBrowser()
    saveLast(10)
    expect(open().data!.history).toMatchObject([{ media: { key: 'episode:12:12011' }, finished: true }])
  })

  it('reads the double slash, a server without scheme and a server in a sub-folder', () => {
    const doubled = new V1Provider('http://alpha.example:8080/', 'marie', PASSWORD)
    const nested = new V1Provider('http://nested.example/iptv', 'marie', PASSWORD)
    saveV1(browser.local, {
      auth_session: { mode: 'xtream', xtreamCreds: { serverUrl: ' alpha.example:8080 ', username: 'marie', password: PASSWORD }, rememberMe: true },
      favorites: [doubled.movie(1, 'Un'), nested.movie(2, 'Deux')],
    })
    const { storage, data } = open()
    expect(keys(data!.favorites)).toEqual(['movie:1'])
    const other = storage.saveAccount({ kind: 'xtream', server: 'https://nested.example/iptv/', username: 'marie', password: 'x' }, { remember: true })
    expect(keys(storage.loadData(other.id).favorites)).toEqual(['movie:2'])
  })

  it('keeps every series, however many channels were opened since', () => {
    saveV1(browser.local, {
      auth_session: alpha.session(),
      continue_watching: [
        ...Array.from({ length: 300 }, (_, index) => watchedV1(alpha.live(index + 1, `Chaîne ${index}`), 0, 0, 9_000 + index)),
        ...Array.from({ length: 250 }, (_, index) => watchedV1(alpha.episodes(index + 1, 'Les Marées', 1)[0], 600, 2700, 1_000 + index)),
      ],
    })
    const { data } = open()
    expect(data!.history.filter((entry) => entry.media.kind === 'episode')).toHaveLength(250)
    expect(data!.history.filter((entry) => entry.media.kind === 'live')).toHaveLength(50)
  })

  it('converts the settings, and never replaces the current ones', () => {
    saveMixedAccounts()
    const { storage } = open()
    expect(storage.loadPreferences()).toMatchObject({ hardwareDecoding: false, autoPlayNext: false, bufferLevel: 'long', audioBoost: false, seekStep: 10 })

    storage.savePreferences({ ...storage.loadPreferences(), layout: 'list', bufferLevel: 'short' })
    saveV1(browser.local, { settings: { bufferSizeMb: 256 } })
    expect(open().storage.loadPreferences()).toMatchObject({ layout: 'list', bufferLevel: 'short' })
  })

  it.each([[16, 'short'], [17, 'normal'], [64, 'normal'], [65, 'long'], [128, 'long'], [129, 'very_long']])('maps a buffer of %i MB to %s', (size, level) => {
    saveV1(browser.local, { settings: { bufferSizeMb: size } })
    expect(open().storage.loadPreferences().bufferLevel).toBe(level)
  })
})

describe('migration without a session', () => {
  it('makes everything wait, without address or password, for the account that signs in', () => {
    saveMixedAccounts()
    browser.local.removeItem('zkplayer_auth_session')
    const { storage, account } = open()
    expect(account).toBeNull()
    expect(oldKeys()).toEqual([])
    for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), OTHER_PASSWORD, '/movie/']) expect(browser.dump()).not.toContain(secret)

    const first = storage.saveAccount({ kind: 'xtream', server: 'http://alpha.example:8080', username: 'marie', password: PASSWORD }, { remember: true })
    const data = storage.loadData(first.id)
    expect(keys(data.favorites)).toEqual(['live:12', 'movie:12', 'series:12'])
    // Nothing tells whose empty folder and untitled progress these are: the first account gets them.
    expect(data.folders.map((folder) => folder.name)).toEqual(['Soirées', 'À trier'])
    expect(keys(data.history)).toContain('series:88')
  })

  it('gives a private sign-in a copy, and keeps the original for later', () => {
    saveV1(browser.local, { favorites: [alpha.movie(1, 'Un')] })
    const draft = { kind: 'xtream', server: 'http://alpha.example:8080', username: 'marie', password: PASSWORD } as const
    const { storage } = open()
    expect(keys(storage.loadData(storage.saveAccount(draft, { remember: false }).id).favorites)).toEqual(['movie:1'])

    browser.closeTab()
    const later = open().storage
    expect(later.listAccounts()).toEqual([])
    expect(keys(later.loadData(later.saveAccount(draft, { remember: true }).id).favorites)).toEqual(['movie:1'])
    expect(waiting()).toEqual([])
  })

  it('attaches waiting data when an account moves to its server', () => {
    saveV1(browser.local, { auth_session: beta.session(), favorites: [alpha.movie(1, 'Un')] })
    const { storage, account } = open()
    storage.updateAccount(account!.id, { server: 'http://alpha.example:8080', username: 'marie' })
    expect(keys(storage.loadData(account!.id).favorites)).toEqual(['movie:1'])
  })
})

describe('migration of a playlist', () => {
  const entry = (position: number, type: string, title: string, streamUrl: string, categoryId = 'general') => ({
    id: `${type}_${position}`, title, streamUrl, type, icon: '', categoryId, ...(type === 'series' ? { seriesId: position } : {}),
  })
  const stream = (kind: string, id: number, ext: string) => `http://cdn.example/${kind}/marie/${encodeURIComponent(PASSWORD)}/${id}.${ext}`
  const session = (playlistUrl: string, name = 'Ma Playlist M3U') => ({ mode: 'm3u', m3uCreds: { playlistUrl, name }, rememberMe: true })
  const PLAYLIST = `http://alpha.example/get.php?username=marie&password=${encodeURIComponent(PASSWORD)}&type=m3u_plus`

  const news = entry(1, 'live', 'Info 24', 'https://news.example/hls/index.m3u8?token=abc')
  const film = entry(812, 'movie', 'Le Phare', stream('movie', 9001, 'mkv'))
  const cinema = entry(3, 'movie', 'Canal+ Cinema', stream('live', 55, 'ts'), 'cinema')
  const episode = entry(900, 'series', 'Les Marées S02E03 - Le phare', stream('series', 777, 'mp4'), 'series_vf')

  it('gives the ids of the current parser, whatever the old position', () => {
    saveV1(browser.local, { auth_session: session(PLAYLIST), favorites: [news, film, cinema, episode] })
    const { account, data } = open()
    expect(account).toMatchObject({ kind: 'm3u', label: 'Ma playlist', origin: 'http://alpha.example' })
    expect(keys(data!.favorites)).toEqual([
      `live:${m3uItemId(news.streamUrl, news.title)}`, 'movie:xmovie9001', 'live:xlive55',
      `episode:${m3uSeriesId('Les Marées')}:xseries777`,
    ])
    expect(data!.favorites[3]).toMatchObject({ title: 'Le phare', seriesTitle: 'Les Marées', season: 2, episode: 3 })
  })

  it('finds an entry again when its title holds HTML entities', () => {
    const url = 'https://vod.example/tom.mp4'
    saveV1(browser.local, { auth_session: session('https://lists.example/a.m3u'), favorites: [entry(4, 'movie', 'Tom &amp; Jerry', url)] })
    expect(open().data!.favorites[0]).toMatchObject({ title: 'Tom & Jerry', id: m3uItemId(url, 'Tom & Jerry') })
  })

  it('repairs a title that version 1 cut inside an attribute', () => {
    const url = 'https://vod.example/phare.mp4'
    saveV1(browser.local, {
      auth_session: session('https://lists.example/a.m3u', 'Salon'),
      favorites: [entry(4, 'movie', 'VF" tvg-id="12",Le Phare, de nuit', url), entry(5, 'movie', 'Le "Phare", le retour', url)],
    })
    const { account, data } = open()
    expect(account!.label).toBe('Salon')
    expect(data!.favorites.map((item) => item.title)).toEqual(['Le Phare, de nuit', 'Le "Phare", le retour'])
    expect(data!.favorites[0].id).toBe(m3uItemId(url, 'Le Phare, de nuit'))
  })

  it('does not hand a playlist entry to an Xtream session, but does to the next playlist', () => {
    saveV1(browser.local, { auth_session: beta.session(), favorites: [news, film] })
    const { storage, data } = open()
    expect(data!.favorites).toEqual([])
    const playlist = storage.saveAccount({ kind: 'm3u', url: 'https://lists.example/a.m3u' }, { remember: true })
    expect(storage.loadData(playlist.id).favorites).toHaveLength(2)
  })

  it('translates the entries when the same subscription is opened as an Xtream account', () => {
    saveV1(browser.local, { favorites: [news, film, episode] })
    const { storage } = open()
    const account = storage.saveAccount({ kind: 'xtream', server: 'http://cdn.example', username: 'marie', password: PASSWORD }, { remember: true })
    expect(keys(storage.loadData(account.id).favorites)).toEqual(['movie:9001'])
    // The address names no Xtream series: the original list still waits for its playlist.
    const playlist = storage.saveAccount({ kind: 'm3u', url: PLAYLIST }, { remember: true })
    expect(storage.loadData(playlist.id).favorites).toHaveLength(3)
  })
})

describe('secrets', () => {
  it('leaves no password anywhere after a sign-out', async () => {
    saveMixedAccounts()
    const leaky = { ...alpha.movie(5, 'Fuite'), poster: `http://alpha.example:8080/images/marie/${PASSWORD}/5.jpg` }
    browser.local.setItem('zkplayer_favorites', JSON.stringify([leaky, ...JSON.parse(browser.local.getItem('zkplayer_favorites')!)]))
    const { storage, account } = open()
    expect(keys(storage.loadData(account!.id).favorites)).toContain('movie:5')
    storage.forgetSecrets(account!.id)
    await Promise.resolve()

    for (const secret of [PASSWORD, encodeURIComponent(PASSWORD), OTHER_PASSWORD]) expect(browser.dump()).not.toContain(secret)
    expect(storage.getActiveAccount()).not.toHaveProperty('password')
    expect(keys(open().data!.favorites)).toContain('movie:12')
  })

  it('erases an account whose data could not be converted yet', async () => {
    saveMixedAccounts()
    browser.local.quota = 9_000
    const { storage, account } = open()
    await storage.deleteAccount(account!.id)
    expect(browser.dump()).not.toContain(PASSWORD)
    expect(open().account).toBeNull()
  })

  it('leaves none even when the storage is too full to convert the data', () => {
    saveMixedAccounts()
    browser.local.quota = 9_000
    const { storage, account } = open()
    expect(oldKeys()).toContain('zkplayer_favorites')
    storage.forgetSecrets(account!.id)
    expect(browser.dump()).not.toContain(PASSWORD)

    browser.local.quota = 5_000_000
    const reopened = open().storage
    const again = reopened.saveAccount({ kind: 'xtream', server: 'http://alpha.example:8080', username: 'marie', password: 'neuf' }, { remember: true })
    expect(keys(reopened.loadData(again.id).favorites)).toEqual(['live:12', 'movie:12', 'series:12'])
  })

  it('removes the old catalogs only once the rest is safe', () => {
    saveMixedAccounts()
    browser.local.quota = 0
    open()
    expect(browser.legacyCatalogsDeleted).toBe(0)
    browser.local.quota = 5_000_000
    open()
    expect(browser.legacyCatalogsDeleted).toBe(1)
    expect(oldKeys()).toEqual([])
  })
})

describe('accidents', () => {
  function expected(): { data: AccountData; groups: LegacyGroup[]; id: string } {
    const reference = new FakeBrowser()
    const current = browser
    browser = reference
    saveMixedAccounts()
    const { account, data } = open()
    const groups = waiting()
    browser = current
    return { data: data!, groups, id: account!.id }
  }

  it('gives the same result when it runs again on the same data', () => {
    const reference = expected()
    saveMixedAccounts()
    open()
    saveMixedAccounts()
    const { storage, data } = open()
    expect(storage.listAccounts()).toHaveLength(1)
    expect(data).toEqual(reference.data)
    expect(waiting()).toEqual(reference.groups)
  })

  it('loses nothing when the browser stops before any single write or removal', () => {
    const reference = expected()
    let changes = 0
    saveMixedAccounts()
    browser.local.beforeChange = () => { changes++ }
    open()
    expect(changes).toBeGreaterThan(9)

    for (let stop = 1; stop <= changes; stop++) {
      browser = new FakeBrowser()
      saveMixedAccounts()
      let count = 0
      let stopped = false
      // From this point on nothing reaches the disk, as if the process had died.
      browser.local.beforeChange = () => {
        if (++count >= stop) stopped = true
        if (stopped) throw new Error('process killed')
      }
      open()
      browser.local.beforeChange = () => {}
      browser.closeTab()

      const { storage, data } = open()
      expect(storage.listAccounts(), `stop ${stop}`).toHaveLength(1)
      expect(data, `stop ${stop}`).toEqual(reference.data)
      expect(waiting(), `stop ${stop}`).toEqual(reference.groups)
      expect(oldKeys(), `stop ${stop}`).toEqual([])
    }
  })

  it('keeps the old data when the storage pretends to write', () => {
    saveMixedAccounts()
    browser.local.setItem = () => {}
    open()
    expect(oldKeys()).toHaveLength(7)
  })

  it('makes room by itself when chains of episodes fill the storage', () => {
    const episodes = alpha.episodes(12, 'Les Marées', 200)
    saveV1(browser.local, {
      auth_session: alpha.session(), favorites: [alpha.movie(1, 'Un')],
      continue_watching: episodes.slice(0, 30).map((episode, index) => watchedV1(episode, 100, 2700, 1000 + index)),
    })
    browser.local.quota = browser.local.size
    expect(browser.local.quota).toBeGreaterThan(2_000_000)
    const { data, onStorageProblem } = open()
    const problem = vi.fn()
    onStorageProblem(problem)
    expect(problem).not.toHaveBeenCalled()
    expect(oldKeys()).toEqual([])
    expect(data!.history).toMatchObject([{ media: { key: 'episode:12:12030' } }])
    expect(Object.keys(data!.watched)).toHaveLength(30)
  })

  it('works in memory, keeps the old data and says so when nothing can be written', () => {
    saveMixedAccounts()
    const before = JSON.parse(browser.local.getItem('zkplayer_favorites')!)
    browser.local.quota = 0
    const { storage, account, data, onStorageProblem } = open()
    const problem = vi.fn()
    onStorageProblem(problem)
    expect(problem).toHaveBeenCalledWith({ target: 'data', reason: 'full' })
    expect(keys(data!.favorites)).toEqual(['live:12', 'movie:12', 'series:12'])
    expect(storage.saveData(account!.id, { ...data!, favorites: [] })).toBe(false)
    expect(storage.loadData(account!.id).favorites).toEqual([])
    expect(JSON.parse(browser.local.getItem('zkplayer_favorites')!)).toEqual(before)
  })

  it('skips damaged entries and keeps their neighbours', () => {
    saveV1(browser.local, {
      auth_session: alpha.session(),
      favorites: [
        null, 42, {}, { id: 'movie_undefined', type: 'movie', title: 'X' }, { id: 'radio_1', type: 'radio', title: 'X' },
        alpha.movie(1, 'Un'), { ...alpha.movie(2, 'Deux'), title: null }, { ...alpha.movie(3, 'Trois'), poster: { a: 1 }, containerExtension: 7 },
      ],
      continue_watching: [
        { id: 'movie_1', media: null }, { id: 'movie_4', media: { ...alpha.movie(4, 'Quatre'), id: undefined }, currentTime: 'x', duration: null, lastWatched: 5 },
      ],
      custom_folders_v1: [{ name: 'Sans id', items: [alpha.movie(5, 'Cinq'), null] }, { id: 'x', items: [] }, 'cassé'],
      series_progress_v1: { 7: null, 8: { mediaId: 'series_8_e80', seasonNum: 'x' }, 9: { mediaId: 9 } },
      settings: 'pas du json',
    })
    const { data } = open()
    expect(data!.favorites.map((item) => [item.key, item.title])).toEqual([['movie:1', 'Un'], ['movie:2', 'Sans titre'], ['movie:3', 'Trois']])
    expect(keys(data!.history)).toEqual(['movie:4', 'movie:1', 'series:8'])
    expect(data!.folders).toMatchObject([{ name: 'Sans id', items: [{ key: 'movie:5' }] }])
  })

  it('recovers the readable start of a list that was cut short', () => {
    const text = JSON.stringify([{ ...alpha.movie(1, 'Un {"]'), nested: [{}] }, alpha.movie(2, 'Deux \\"'), alpha.movie(3, 'Trois')])
    saveV1(browser.local, { auth_session: alpha.session(), favorites: text.slice(0, -40) })
    expect(keys(open().data!.favorites)).toEqual(['movie:1', 'movie:2'])
  })

  it('keeps every favorite, even beyond the usual limit', () => {
    const favorites = Array.from({ length: 1_500 }, (_, index) => alpha.movie(index + 1, `Film ${index + 1}`))
    saveV1(browser.local, { auth_session: alpha.session(), favorites })
    const { storage, account, data } = open()
    expect(data!.favorites).toHaveLength(1_500)
    expect(storage.saveData(account!.id, data!)).toBe(true)
    expect(storage.loadData(account!.id).favorites).toHaveLength(1_500)
  })
})
