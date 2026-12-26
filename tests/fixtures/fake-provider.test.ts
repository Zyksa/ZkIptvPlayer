import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { IDS, PASSWORD, startFakeProvider, type FakeProvider } from './fake-provider.mjs'

let provider: FakeProvider
beforeAll(async () => { provider = await startFakeProvider({ slowMs: 200 }) })
afterAll(() => provider.close())

function api(username: string, params: Record<string, string> = {}, password = PASSWORD) {
  return fetch(`${provider.url}/player_api.php?${new URLSearchParams({ username, password, ...params })}`)
}
// The answers are untrusted, loosely shaped JSON, exactly what the app has to validate.
const json = async (username: string, params?: Record<string, string>, password?: string) => (await api(username, params, password)).json()

describe('catalog', () => {
  it('serves the announced number of entries', async () => {
    expect(await json('demo', { action: 'get_live_streams' })).toHaveLength(3_200)
    expect(await json('demo', { action: 'get_vod_streams' })).toHaveLength(6_500)
    expect(await json('demo', { action: 'get_series' })).toHaveLength(1_800)
    expect(await json('empty', { action: 'get_series' })).toEqual([])
  })

  it('serves 200,000 entries to the "huge" account', async () => {
    const actions = ['get_live_streams', 'get_vod_streams', 'get_series']
    const lists = await Promise.all(actions.map((action) => json('huge', { action })))
    expect(lists.reduce((total, list) => total + list.length, 0)).toBe(200_000)
  }, 30_000)

  it('contains the awkward cases', async () => {
    const movies = await json('demo', { action: 'get_vod_streams' })
    const ratings = new Set(movies.map((movie: { rating: unknown }) => movie.rating))
    expect(ratings).toContain('N/A')
    expect(ratings).toContain('0')

    const series = await json('demo', { action: 'get_series' })
    expect(movies[0].stream_id).toBe(IDS.shared)
    expect(series[0].series_id).toBe(IDS.shared)

    const { episodes } = await json('demo', { action: 'get_series_info', series_id: String(IDS.longSeries) })
    expect(Object.values(episodes).flat()).toHaveLength(1_000)
  })

  it('encodes the TV guide in base64, with the program on air first', async () => {
    const { epg_listings: [now] } = await json('demo', { action: 'get_short_epg', stream_id: '1', limit: '2' })
    expect(Buffer.from(now.title, 'base64').toString('utf8')).toBe('Le journal de l’été')
    expect(Number(now.start_timestamp) * 1000).toBeLessThanOrEqual(Date.now())
    expect(Number(now.stop_timestamp) * 1000).toBeGreaterThan(Date.now())
  })
})

describe('playlists', () => {
  it('serves tricky entries, then the whole catalog', async () => {
    const text = await (await fetch(`${provider.url}/get.php?username=demo&password=${PASSWORD}&type=m3u_plus`)).text()
    expect(text.match(/^#EXTINF/gm)).toHaveLength(12 + 3_200 + 6_500 + 1_800)
    expect(text).toContain('group-title="Infos, Sport & Cie",Infos, sport, météo')
    expect(text).toContain('group-title="Русские"')
    expect(text).toContain('group-title="عربي"')
    expect(text).toContain('Les Marées S01E02')
    expect(text).toContain(`${provider.url}/live/demo/${PASSWORD}/1.ts`)
  })

  it('serves a playlist whose stream URLs only carry a changing token', async () => {
    const text = await (await fetch(`${provider.url}/playlist/demo.m3u?token=t1`)).text()
    expect(text).toContain(`${provider.url}/files/live-1.ts?token=t1`)
    expect(text).not.toContain('/live/demo/')
  })
})

describe('failures', () => {
  it('reports refused, expired and disabled accounts', async () => {
    expect(await json('demo', {}, 'wrong')).toEqual({ user_info: { auth: 0 } })
    expect(await json('badpassword')).toEqual({ user_info: { auth: 0 } })
    expect((await json('expired')).user_info.status).toBe('Expired')
    expect((await json('disabled')).user_info.status).toBe('Disabled')
    expect((await json('demo')).user_info).toMatchObject({ auth: 1, status: 'Active' })
  })

  it('breaks answers in every announced way', async () => {
    expect(await (await api('html')).text()).toContain('<html>')
    expect((await api('error500')).status).toBe(500)
    await expect(api('offline')).rejects.toThrow()
    const cut = await api('cut')
    expect(cut.status).toBe(200)
    await expect(cut.text()).rejects.toThrow()

    const startedAt = performance.now()
    expect((await json('slow')).user_info.auth).toBe(1)
    expect(performance.now() - startedAt).toBeGreaterThan(150)

    const url = `${provider.url}/player_api.php?username=silent&password=${PASSWORD}`
    await expect(fetch(url, { signal: AbortSignal.timeout(300) })).rejects.toThrow()
  })

  it('can break a single request, or an account while a test runs', async () => {
    expect((await api('error500.get_series-x')).status).toBe(200)
    expect((await api('error500.get_series-x', { action: 'get_series' })).status).toBe(500)

    provider.setFailure('demo-x', 'error500')
    expect((await api('demo-x')).status).toBe(500)
    expect((await api('demo-y')).status).toBe(200)
    provider.setFailure('demo-x', null)
    expect((await api('demo-x')).status).toBe(200)
  })
})
