import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { IDS, PASSWORD, SIZES, startFakeProvider, type FakeProvider } from '../../tests/fixtures/fake-provider.mjs'
import { AppError } from '@/contracts'
import { buildSection } from './section'
import {
  parseAccountStatus, parseCategories, parseJson, parseLiveStreams, parseMovieDetail, parseMovies, parseSeriesDetail, parseSeriesList, parseShortEpg,
} from './xtream-schema'

const codeOf = (action: () => unknown) => {
  try {
    action()
  } catch (error) {
    if (error instanceof AppError) return error.code
    throw error
  }
  return 'no error'
}
const base64 = (text: string) => Buffer.from(text, 'utf8').toString('base64')

describe('account', () => {
  it.each([
    [{ user_info: { auth: 0 } }, 'bad_credentials'],
    [{ user_info: { auth: '0', status: 'Active' } }, 'bad_credentials'],
    [{ user_info: { auth: false } }, 'bad_credentials'],
    [{ user_info: null }, 'bad_credentials'],
    [{ user_info: { auth: 1, status: 'Expired' } }, 'expired'],
    [{ user_info: { auth: 1, status: 'Banned' } }, 'disabled'],
    [{ user_info: { auth: 1, status: 'Disabled' } }, 'disabled'],
    [{ hello: 'world' }, 'not_iptv'],
    [[], 'not_iptv'],
    [null, 'not_iptv'],
    ['ok', 'not_iptv'],
  ])('%j gives %s', (answer, code) => {
    expect(codeOf(() => parseAccountStatus(answer))).toBe(code)
  })

  it('reads numbers sent as text, and an unlimited account', () => {
    expect(parseAccountStatus({ user_info: { auth: '1', status: 'Active', exp_date: '1893456000', max_connections: '2', active_cons: 0 } }))
      .toEqual({ status: 'active', expiresAt: 1_893_456_000, maxConnections: 2, activeConnections: 0 })
    expect(parseAccountStatus({ user_info: { auth: 1, status: 'Active', exp_date: null } })).toEqual({ status: 'active', expiresAt: null })
    expect(parseAccountStatus({ user_info: { auth: 1, status: 'Trial' } }).status).toBe('unknown')
  })

  it('refuses a web page', () => {
    expect(codeOf(() => parseJson('<html></html>'))).toBe('not_iptv')
    expect(parseJson('[1]')).toEqual([1])
  })
})

describe('lists', () => {
  it('copies the known fields only', () => {
    const hostile = {
      stream_id: '12', name: '  Le\n Phare ', category_id: 3, rating: '7,5', added: '1700000000', container_extension: '.MKV', stream_icon: 'http://img.example/1.jpg',
      streamUrl: '\\\\evil\\s\\x.exe', url: 'file:///c:/x.exe', direct_source: 'http://evil.example', kind: 'live', __proto__: { polluted: true },
    }
    expect(parseMovies([hostile], [])).toEqual([
      { id: '12', kind: 'movie', title: 'Le Phare', categoryId: '3', poster: 'http://img.example/1.jpg', addedAt: 1_700_000_000, rating: 7.5, ext: 'mkv' },
    ])
  })

  it('ignores unusable entries and values', () => {
    const items = parseMovies([
      null, 'x', {}, { stream_id: '../../etc', name: 'A' }, { stream_id: 'a:b', name: 'B' },
      { stream_id: 1, name: null, category_id: null, category_ids: [8, 9], rating: 'N/A', added: 'hier', container_extension: 'mkv/../x', stream_icon: 'javascript:alert(1)' },
      { stream_id: 1, name: 'Le même, dans un autre dossier' },
      { stream_id: 2, name: 'x'.repeat(100_000), rating: '0' },
      { stream_id: 3, name: 'C', rating: 85 },
    ], [])
    expect(items[0]).toEqual({ id: '1', kind: 'movie', title: 'Sans titre', categoryId: '8', otherCategoryIds: ['9'] })
    expect(items.map(({ id }) => id)).toEqual(['1', '2', '3'])
    expect(items[1].title).toHaveLength(300)
    expect(items.every(({ rating }) => rating === undefined)).toBe(true)
  })

  it('gathers every folder of a content, listed or repeated', () => {
    const entries = [
      { name: 'Le Phare', category_id: '1', category_ids: [1, 2] }, { name: 'Autre titre', category_id: 3 }, { name: 'Le Phare', category_id: '2', category_ids: null },
    ]
    const expected = { title: 'Le Phare', categoryId: '1', otherCategoryIds: ['2', '3'] }
    const lists = [
      parseLiveStreams(entries.map((entry) => ({ ...entry, stream_id: 5 })), []),
      parseMovies(entries.map((entry) => ({ ...entry, stream_id: 5 })), []),
      parseSeriesList(entries.map((entry) => ({ ...entry, series_id: 5 })), []),
    ]
    for (const items of lists) {
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject(expected)
    }
    expect(parseMovies([{ stream_id: 1, name: 'A' }, { stream_id: 1, name: 'A', category_id: 4 }], [])).toEqual([{ id: '1', kind: 'movie', title: 'A', categoryId: '4' }])
    expect(parseMovies([{ stream_id: 1, name: 'A', category_id: 4, category_ids: [4] }], [])[0]).not.toHaveProperty('otherCategoryIds')
  })

  it('drops an image whose address carries the credentials', () => {
    expect(parseLiveStreams([{ stream_id: 1, name: 'A', stream_icon: 'http://tv.example/demo/zk-secret/1.png' }], ['demo', 'zk-secret'])[0].poster).toBeUndefined()
  })

  it('reads the year from the field, the date or the title', () => {
    expect(parseMovies([{ stream_id: 1, name: 'Heat (1995)' }, { stream_id: 2, name: 'Heat', year: '1995' }], []).map(({ year }) => year)).toEqual([1995, 1995])
    expect(parseSeriesList([{ series_id: 1, name: 'A', releaseDate: '2004-09-22' }], [])[0].year).toBe(2004)
  })

  it('refuses an answer that is not a list', () => {
    for (const answer of [{}, null, 'x', { 0: {} }]) expect(codeOf(() => parseMovies(answer, []))).toBe('not_iptv')
    expect(codeOf(() => parseCategories({}))).toBe('not_iptv')
  })

  it('reports an account refused between two requests', () => {
    expect(codeOf(() => parseMovies({ user_info: { auth: 1, status: 'Expired' } }, []))).toBe('expired')
  })

  it('takes the status of a working account for an empty list', () => {
    expect(parseSeriesList({ user_info: { auth: 1, status: 'Active' } }, [])).toEqual([])
    expect(parseCategories({ user_info: { auth: 1, status: 'Active' } })).toEqual([])
  })

  it('decodes the HTML entities of every text shown', () => {
    const text = 'Tom &amp; Jerry &lt;&#39;&#039;&#x27;&apos;&quot;&gt; &amp;lt; &nbsp; R&B; AT&T'
    const clean = 'Tom & Jerry <\'\'\'\'"> &lt; &nbsp; R&B; AT&T'
    expect(parseMovies([{ stream_id: 1, name: text }], [])[0].title).toBe(clean)
    expect(parseCategories([{ category_id: 1, category_name: text }])[0].name).toBe(clean)
    const detail = parseSeriesDetail({ info: { plot: text, genre: text }, seasons: [{ season_number: 1, name: text }], episodes: { 1: [{ id: 1, title: text, info: { plot: text } }] } }, [])
    expect(detail).toMatchObject({ plot: clean, genre: clean, seasons: [{ name: clean, episodes: [{ title: clean, plot: clean }] }] })
    const listing = { title: base64(text), description: base64(text), start_timestamp: 1, stop_timestamp: 2 }
    expect(parseShortEpg({ epg_listings: [listing] })[0]).toMatchObject({ title: clean, description: clean })
  })
})

describe('details', () => {
  it('accepts a film without details', () => {
    expect(parseMovieDetail({ info: [], movie_data: [] }, [])).toEqual({})
    expect(parseMovieDetail([], [])).toEqual({})
    expect(codeOf(() => parseMovieDetail('x', []))).toBe('not_iptv')
  })

  it.each([
    ['0000-00-00', undefined], ['0000-00-00 00:00:00', undefined], ['2004-02-31', undefined], ['2004-13-01', undefined], ['31/02/2004', undefined], ['00/00/0000', undefined], ['N/A', undefined], ['0', undefined],
    ['2004-02-29', '2004-02-29'], ['2004-02-29 00:00:00', '2004-02-29 00:00:00'], ['29/02/2004', '29/02/2004'], ['02/29/2004', '02/29/2004'], ['2004', '2004'], ['3 mars 1980', '3 mars 1980'],
  ])('reads the release date %s as %s', (written, expected) => {
    expect(parseMovieDetail({ info: { releasedate: written } }, []).releaseDate).toBe(expected)
  })

  it('looks further when a date is impossible, and keeps its year when there is one', () => {
    expect(parseMovieDetail({ info: { releaseDate: '0000-00-00', release_date: '2004-02-29' } }, [])).toMatchObject({ releaseDate: '2004-02-29', year: 2004 })
    expect(parseMovieDetail({ info: { releaseDate: '2004-00-00' } }, [])).toEqual({ year: 2004 })
    expect(parseSeriesList([{ series_id: 1, name: 'A', releaseDate: '0000-00-00' }], [])[0].year).toBeUndefined()
  })

  it('falls back on the written duration', () => {
    const durationOf = (info: object) => parseMovieDetail({ info }, []).durationSec
    expect(durationOf({ duration_secs: '6300' })).toBe(6_300)
    expect(durationOf({ duration_secs: 0, duration: '1h 45min' })).toBe(6_300)
    expect(durationOf({ duration: '01:45' })).toBe(6_300)
    expect(durationOf({ duration_secs: 0, duration: '00:00:00' })).toBeUndefined()
  })

  it('sorts seasons and episodes, given as an object or as an array', () => {
    const episode = (id: number, season: number, number: unknown, title = '') => ({ id, season, episode_num: number, title, info: [], streamUrl: 'x' })
    const expected = [[0, [1]], [1, [1, 2]], [10, [1]]]
    const numbers = (episodes: unknown) => parseSeriesDetail({ info: [], seasons: [], episodes }, []).seasons.map((season) => [season.number, season.episodes.map(({ number }) => number)])
    expect(numbers({ 10: [episode(4, 10, 1)], 1: [episode(3, 1, '2'), episode(2, 1, 1)], 0: [episode(1, 0, 1)] })).toEqual(expected)
    expect(numbers([[episode(1, 0, 1)], [episode(3, 1, 2), episode(2, 1, 1)], [episode(4, 10, 1)]])).toEqual(expected)
    expect(numbers([])).toEqual([])
  })

  it('cleans names', () => {
    const { seasons } = parseSeriesDetail({
      info: { name: 'Les Marées' },
      seasons: [{ season_number: 1, name: 'Season 1' }, { season_number: 2, name: "L'île" }],
      episodes: { 1: [{ id: 1, episode_num: 1, title: 'Épisode 1 : Épisode 1' }], 2: [{ id: 2, episode_num: 1, title: 'Les Marées - S02E01 - Le retour' }] },
    }, [])
    expect(seasons.map(({ name, episodes }) => [name, episodes[0].title])).toEqual([[undefined, 'Épisode 1'], ["L'île", 'Le retour']])
  })
})

describe('guide', () => {
  it('decodes texts, sorts programs and skips unusable ones', () => {
    expect(parseShortEpg({
      epg_listings: [
        { title: base64('Météo'), start_timestamp: '200', stop_timestamp: 300, description: '' },
        { title: base64('Фильм недели'), start_timestamp: 100, stop_timestamp: 200, description: base64('Deux\nlignes') },
        { title: 'Film', start_timestamp: 300, stop_timestamp: 400 },
        { title: base64('À l’envers'), start_timestamp: 400, stop_timestamp: 300 },
        { title: '', start_timestamp: 1, stop_timestamp: 2 }, null,
      ],
    })).toEqual([
      { title: 'Фильм недели', description: 'Deux\nlignes', startsAt: 100, endsAt: 200 },
      { title: 'Météo', startsAt: 200, endsAt: 300 },
      { title: 'Film', startsAt: 300, endsAt: 400 },
    ])
    expect(parseShortEpg({})).toEqual([])
    expect(codeOf(() => parseShortEpg('x'))).toBe('not_iptv')
  })
})

describe('with the fake provider', () => {
  let provider: FakeProvider
  beforeAll(async () => { provider = await startFakeProvider() })
  afterAll(() => provider.close())
  const ask = async (username: string, params: Record<string, string> = {}, password = PASSWORD) =>
    parseJson(await (await fetch(`${provider.url}/player_api.php?${new URLSearchParams({ username, password, ...params })}`)).text())
  const secrets = ['demo', PASSWORD]

  it('names the reason of a refusal', async () => {
    expect(parseAccountStatus(await ask('demo'))).toMatchObject({ status: 'active', maxConnections: 2 })
    for (const [username, code] of [['badpassword', 'bad_credentials'], ['expired', 'expired'], ['disabled', 'disabled']] as const) {
      const answer = await ask(username)
      expect(codeOf(() => parseAccountStatus(answer))).toBe(code)
    }
    await expect(ask('html')).rejects.toMatchObject({ code: 'not_iptv' })
  })

  it('reads the whole catalog', async () => {
    const movies = parseMovies(await ask('demo', { action: 'get_vod_streams' }), secrets)
    const categories = parseCategories(await ask('demo', { action: 'get_vod_categories' }))
    const section = buildSection({ kind: 'movie', items: movies, categories })
    expect(movies).toHaveLength(SIZES.demo.movies)
    expect(movies[0]).toMatchObject({ id: String(IDS.shared), kind: 'movie', year: 1980, ext: 'mkv' })
    for (const { rating } of movies) expect(rating === undefined || (rating > 0 && rating <= 10)).toBe(true)
    expect(section.categories.reduce((total, { count }) => total + count, 0)).toBe(movies.length)

    const live = parseLiveStreams(await ask('demo', { action: 'get_live_streams' }), secrets)
    expect(live[0]).toMatchObject({ id: '1', number: 1, epgId: 'channel-1.fr' })
    expect(parseSeriesList(await ask('demo', { action: 'get_series' }), secrets)[0]).toMatchObject({ id: String(IDS.shared), kind: 'series', year: 1990 })
  })

  it('reads details and the guide', async () => {
    const movie = parseMovieDetail(await ask('demo', { action: 'get_vod_info', vod_id: String(IDS.shared) }), secrets)
    expect(movie).toMatchObject({ durationSec: 6_300, videoCodec: 'h264', audioCodec: 'ac3', releaseDate: '1980-03-08', year: 1980 })
    expect(parseMovieDetail(await ask('demo', { action: 'get_vod_info', vod_id: String(IDS.movieWithoutDetail) }), secrets)).toEqual({})

    const { seasons } = parseSeriesDetail(await ask('demo', { action: 'get_series_info', series_id: String(IDS.longSeries) }), secrets)
    expect(seasons.map(({ number }) => number)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    expect(seasons.flatMap(({ episodes }) => episodes)).toHaveLength(1_000)
    expect(seasons[0].episodes[0]).toMatchObject({ season: 1, number: 1, title: 'Marée oublié', durationSec: 2_700 })

    const [now] = parseShortEpg(await ask('demo', { action: 'get_short_epg', stream_id: '1' }))
    expect(now.title).toBe('Le journal de l’été')
    expect(now.startsAt * 1000).toBeLessThanOrEqual(Date.now())
  })
})
