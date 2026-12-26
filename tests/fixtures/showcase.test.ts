import { afterAll, beforeAll, expect, it } from 'vitest'
import { PASSWORD, startFakeProvider, type FakeProvider } from './fake-provider.mjs'
import { SHOWCASE_USERNAME } from './showcase.mjs'

let provider: FakeProvider
beforeAll(async () => { provider = await startFakeProvider() })
afterAll(() => provider.close())

const json = async (username: string, params: Record<string, string>) =>
  (await fetch(`${provider.url}/player_api.php?${new URLSearchParams({ username, password: PASSWORD, ...params })}`)).json()
const picture = async (url: string) => {
  const response = await fetch(url)
  return { status: response.status, type: response.headers.get('content-type'), svg: await response.text() }
}

const LISTS = [['get_live_streams', 'stream_icon'], ['get_vod_streams', 'stream_icon'], ['get_series', 'cover']] as const

it.each(LISTS)('gives every entry of %s its own title and its own picture', async (action, image) => {
  const list: Record<string, string>[] = await json(SHOWCASE_USERNAME, { action })
  expect(list.length).toBeGreaterThan(15)
  expect(new Set(list.map(({ name }) => name)).size).toBe(list.length)

  const pictures = await Promise.all(list.map((entry) => picture(entry[image])))
  expect(pictures.filter(({ status, type }) => status !== 200 || type !== 'image/svg+xml')).toEqual([])
  expect(new Set(pictures.map(({ svg }) => svg)).size).toBe(list.length)
})

it('draws pictures that load nothing and run nothing', async () => {
  const [film] = await json(SHOWCASE_USERNAME, { action: 'get_vod_streams' })
  const { svg } = await picture(film.stream_icon)
  expect(svg).toContain('<path')
  expect(svg).not.toMatch(/<script|<image|href=|url\((?!#)/)
})

it('describes a film and a series under the title of their list', async () => {
  const film = (await json(SHOWCASE_USERNAME, { action: 'get_vod_streams' }))[4]
  const details = await json(SHOWCASE_USERNAME, { action: 'get_vod_info', vod_id: String(film.stream_id) })
  expect(details.movie_data.name).toBe(film.name)
  expect(details.info.movie_image).toBe(film.stream_icon)
  expect(details.info.plot).not.toMatch(/^Résumé/)

  const series = (await json(SHOWCASE_USERNAME, { action: 'get_series' }))[4]
  const { info, episodes } = await json(SHOWCASE_USERNAME, { action: 'get_series_info', series_id: String(series.series_id) })
  expect(info).toMatchObject({ name: series.name, cover: series.cover, plot: series.plot })
  expect(episodes['2'][2].title).toMatch(new RegExp(`^${series.name} - S02E03 - `))
})

it('answers nothing for a content that does not exist', async () => {
  expect((await json(SHOWCASE_USERNAME, { action: 'get_vod_info', vod_id: '999999' })).info).toEqual([])
  expect((await json(SHOWCASE_USERNAME, { action: 'get_series_info', series_id: '999999' })).episodes).toEqual([])
  expect((await picture(`${provider.url}/showcase/movie/999.svg`)).status).toBe(404)
})

it('leaves the other accounts as they were', async () => {
  const [film] = await json('demo', { action: 'get_vod_streams' })
  expect(film).toMatchObject({ name: 'Phare oublié (1980)', stream_icon: `${provider.url}/images/movie/0.svg` })
  expect((await picture(film.stream_icon)).svg).toBe(
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="100%" height="100%" fill="hsl(0 45% 35%)"/></svg>',
  )
})
