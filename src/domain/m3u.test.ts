import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PASSWORD, SIZES, startFakeProvider, type FakeProvider } from '../../tests/fixtures/fake-provider.mjs'
import { AppError } from '@/contracts'
import { parseM3u } from './m3u'

const playlist = (...entries: [info: string, url: string][]) => ['#EXTM3U', ...entries.map(([info, url]) => `#EXTINF:-1 ${info}\n${url}`)].join('\n')
/** Kind given to one entry. */
function kindOf(url: string, title: string, group = '') {
  const sections = parseM3u(playlist([`group-title="${group}",${title}`, url]))
  return (['live', 'movie', 'series'] as const).filter((kind) => sections[kind].items.length > 0).join()
}

describe('classification', () => {
  it.each([
    // The address decides first.
    ['http://tv.example/live/u/p/1.ts', 'Canal+ Cinema', 'FR CINEMA HD', 'live'],
    ['http://tv.example/live/u/p/2.m3u8', 'Canal+ Series S01E02', 'Séries', 'live'],
    ['http://tv.example/movie/u/p/3.mkv', 'Le Phare', 'Séries FR', 'movie'],
    ['http://tv.example/series/u/p/4.mp4', 'Le départ', 'Divers', 'series'],
    ['http://tv.example/u/p/5', 'beIN 1', 'Films', 'live'],
    ['http://tv.example/u/p/5.ts', 'Canal+ Séries S01E02', 'Films', 'live'],
    ['http://tv.example/u/p/5.m3u8', 'beIN 1', 'Séries', 'live'],
    ['http://tv.example/u/p/5.mkv', 'Le Phare', '', 'movie'],
    // The host is not the path.
    ['http://live/cdn/films/a.mp4', 'Le Phare', '', 'movie'],
    // Then the extension, refined by the title for videos.
    ['http://cdn.example/a.ts', 'beIN 1', 'SPORT UHD', 'live'],
    ['http://cdn.example/a.m3u8', 'beIN 1', 'Films', 'movie'],
    ['http://cdn.example/a.m3u8', 'beIN 1', 'Cinéma', 'live'],
    ['http://cdn.example/a.ts', 'Le Phare', 'Films FR', 'movie'],
    ['http://cdn.example/a.ts', 'Le départ', 'Séries FR', 'series'],
    ['http://cdn.example/a.ts', 'Les Marées S01E02', 'Divers', 'series'],
    ['http://cdn.example/a.m3u8', 'Les Marées S01E02', 'Films', 'series'],
    ['http://cdn.example/a.mkv', 'Le départ', 'Séries FR', 'series'],
    ['http://cdn.example/a.mp4', 'Galaxy S24', 'Films', 'movie'],
    ['http://cdn.example/a.mkv?token=x.ts', 'Galaxy S24', '', 'movie'],
    ['http://cdn.example/a.mkv', 'Les Marées S01E02', 'Films', 'series'],
    ['http://cdn.example/a.m3u8', 'Les Marées 1x02', '', 'series'],
    // Then the group, and live by default.
    ['http://cdn.example/stream?id=1', 'Le Phare', 'VOD FR', 'movie'],
    ['http://cdn.example/stream?id=1', 'Le départ', 'Séries FR', 'series'],
    ['http://cdn.example/stream?id=1', 'Canal+ Cinema', 'FR CINEMA HD', 'live'],
    // Then the folders that version 1 recognized.
    ['http://cdn.example/vod/12', 'Le Phare', 'Divers', 'movie'],
    ['http://cdn.example/Films/12?x=1', 'Le Phare', 'Divers', 'movie'],
    ['http://cdn.example/tv/season/1/12', 'Le départ', 'Divers', 'series'],
    ['http://cdn.example/episodes/12', 'Le départ', 'Divers', 'series'],
    ['http://cdn.example/vod/12.ts', 'Info 24', 'Divers', 'live'],
    ['rtmp://127.0.0.1/app/port', 'Caméra du port', 'Divers', 'live'],
    ['rtsp://10.0.0.2/cam', 'Caméra', '', 'live'],
    ['udp://@239.0.0.1:1234', 'Multicast', '', 'live'],
    ['rtp://@239.0.0.1:1234', 'Multicast', '', 'live'],
    ['mms://radio.example/fm', 'Radio', '', 'live'],
  ])('%s, "%s" in "%s" is %s', (url, title, group, kind) => {
    expect(kindOf(url, title, group)).toBe(kind)
  })
})

describe('entry lines', () => {
  const read = (info: string) => parseM3u(playlist([info, 'http://tv.example/live/u/p/1.ts'])).live.items[0]

  it('starts the title at the first comma outside quotes', () => {
    expect(read('group-title="Films, Action",Heat').title).toBe('Heat')
    expect(read('tvg-name="Infos, sport" group-title="A, B",Infos, sport, météo').title).toBe('Infos, sport, météo')
    expect(read('tvg-name="Le "Grand" soir" group-title="A",Le "Grand" soir, 2').title).toBe('Le "Grand" soir, 2')
    expect(read(',Sans attribut').title).toBe('Sans attribut')
  })

  it('decodes the HTML entities of titles and groups', () => {
    const { live } = parseM3u(playlist(['group-title="Infos &amp; Sport",Tom &amp; Jerry &quot;HD&quot;', 'http://a.example/a.ts']))
    expect([live.items[0].title, live.categories[0].name]).toEqual(['Tom & Jerry "HD"', 'Infos & Sport'])
  })

  it('survives malformed lines', () => {
    expect(read('group-title="Jamais fermé,Heat').title).toBe('Heat')
    expect(read('tvg-name="Heat" group-title="A"').title).toBe('Heat')
    expect(read('tvg-name="Heat" group-title="A",').title).toBe('Heat')
    // The path holds a password, only the file name may be shown.
    expect(read('').title).toBe('1')
  })

  it('does not give the title of an unplayable address to the next one', () => {
    const { live } = parseM3u('#EXTINF:-1 group-title="X",Fichier local\nfile:///c:/a.mkv\nhttp://a.example/b.ts')
    expect(live.items.map(({ title, categoryId }) => [title, categoryId])).toEqual([['b', 'général']])
  })

  it('stays fast on a line made to slow it down', () => {
    const startedAt = performance.now()
    for (const part of ['"', '="" ', '=""\t', 'a="b']) read(part.repeat(300_000))
    expect(performance.now() - startedAt).toBeLessThan(2_000)
  })

  it('reads the channel number, the guide id and the logo', () => {
    expect(read('tvg-id="infos.fr" TVG-CHNO="42" tvg-logo="http://img.example/1.png",Infos')).toMatchObject({ number: 42, epgId: 'infos.fr', poster: 'http://img.example/1.png' })
    expect(read('tvg-id="" tvg-chno="abc" tvg-logo="logo.png",Infos')).toEqual({ id: 'xlive1', kind: 'live', title: 'Infos', categoryId: 'général', ext: 'ts', url: 'http://tv.example/live/u/p/1.ts' })
  })

  it('uses #EXTGRP for its entry only', () => {
    const { live } = parseM3u('#EXTM3U\n#EXTINF:-1,A\n#EXTGRP:Sport\nhttp://a.example/a.ts\n#EXTINF:-1,B\nhttp://a.example/b.ts\n#EXTGRP:Infos\n#EXTINF:-1 group-title="Radio",C\nhttp://a.example/c.ts')
    expect(live.categories.map(({ name }) => name)).toEqual(['Sport', 'Général', 'Radio'])
  })

  it('drops a logo that carries the credentials', () => {
    const text = playlist(['tvg-logo="http://tv.example/logo/zk-secret/1.png",A', 'http://tv.example/live/demo/zk-secret/1.ts'])
    expect(parseM3u(text, { secrets: ['demo', 'zk-secret'] }).live.items[0].poster).toBeUndefined()
  })

  it('accepts a byte order mark, CRLF and entries without #EXTINF', () => {
    const { live } = parseM3u('\ufeff#EXTM3U\r\n\r\nhttp://tv.example/news%20fr.m3u8\r\n')
    expect(live.items[0]).toMatchObject({ title: 'news fr', url: 'http://tv.example/news%20fr.m3u8' })
  })
})

describe('groups, ids and series', () => {
  it('keeps alphabets apart and merges spellings', () => {
    const { live } = parseM3u(playlist(
      ['group-title="Русские",A', 'http://a.example/1.ts'], ['group-title="عربي",B', 'http://a.example/2.ts'],
      ['group-title="Sport",C', 'http://a.example/3.ts'], ['group-title=" SPORT ",D', 'http://a.example/4.ts'],
    ))
    expect(live.categories).toEqual([
      { id: 'русские', name: 'Русские', count: 1 }, { id: 'عربي', name: 'عربي', count: 1 }, { id: 'sport', name: 'Sport', count: 2 },
    ])
  })

  it('numbers the entries that share an id but not an address, in file order', () => {
    const { live } = parseM3u(playlist(
      ['group-title="A",X', 'http://a.example/x.ts'], ['group-title="B",X', 'http://a.example/x.ts?v=2'], ['group-title="A",X', 'http://a.example/x.ts?v=3'],
      ['group-title="C",X', 'http://a.example/x.ts?v=2'],
    ))
    const [first, second] = live.items
    expect(live.items.map(({ id }) => id)).toEqual([first.id, `${first.id}~2`, `${first.id}~3`])
    expect(second).toMatchObject({ categoryId: 'b', otherCategoryIds: ['c'] })
  })

  it('keeps two titles of one address', () => {
    const { live } = parseM3u(playlist(['group-title="A",X', 'http://tv.example/live/u/p/1.ts'], ['group-title="A",X HD', 'http://tv.example/live/u/p/1.ts']))
    expect(live.items.map(({ id, title }) => [id, title])).toEqual([['xlive1', 'X'], ['xlive1~2', 'X HD']])
  })

  it.each([
    ['live', 'http://a.example/x.ts'],
    ['movie', 'http://a.example/x.mkv'],
  ] as const)('puts a repeated %s entry in each of its groups', (kind, url) => {
    const section = parseM3u(playlist(['group-title="A",X', url], ['group-title="B",X', url], ['group-title="A",X', url], ['group-title="C",X', url]))[kind]
    expect(section.items).toHaveLength(1)
    expect(section.items[0]).toMatchObject({ categoryId: 'a', otherCategoryIds: ['b', 'c'] })
    expect(section.items[0].id).not.toContain('~')
    expect(section.categories.map(({ name, count }) => [name, count])).toEqual([['A', 1], ['B', 1], ['C', 1]])
  })

  it('keeps an entry whose groups give it two kinds in both sections', () => {
    const { live, movie } = parseM3u(playlist(['group-title="Divers",X', 'http://a.example/s?id=1'], ['group-title="Films",X', 'http://a.example/s?id=1']))
    expect([live.items.length, movie.items.length]).toEqual([1, 1])
  })

  it('keeps every group of a series, without repeating an episode', () => {
    const { series } = parseM3u(playlist(
      ['group-title="Séries FR",Les Marées S01E01', 'http://a.example/1.mkv'],
      ['group-title="Nouveautés",Les Marées S01E01', 'http://a.example/1.mkv'],
      ['group-title="Nouveautés",Les Marées S01E02', 'http://a.example/2.mkv'],
      ['group-title="Séries FR",Les Marées S01E02', 'http://a.example/2.mkv'],
      ['group-title="Séries FR",Le film de la série', 'http://a.example/series/3.mkv'],
      ['group-title="Nouveautés",Le film de la série', 'http://a.example/series/3.mkv'],
    ))
    expect(series.items.map(({ categoryId, otherCategoryIds }) => [categoryId, otherCategoryIds])).toEqual(Array(2).fill(['séries fr', ['nouveautés']]))
    expect(series.categories.map(({ name, count }) => [name, count])).toEqual([['Séries FR', 2], ['Nouveautés', 2]])
    expect(series.items.map(({ id }) => series.m3uEpisodes![id].map(({ number }) => number))).toEqual([[1, 2], [1]])
  })

  it('gives the same ids when the playlist gains a first line', () => {
    const entries: [string, string][] = [
      ['group-title="A",X', 'http://a.example/x.ts'], ['group-title="B",X', 'http://a.example/x.ts'], ['group-title="A",X', 'http://a.example/x.ts?v=2'],
      ['group-title="Films",Le Phare', 'http://a.example/p.mkv'], ['group-title="Séries",Les Marées S01E01', 'http://a.example/1.mkv'],
    ]
    const ids = (...added: [string, string][]) => {
      const { live, movie, series } = parseM3u(playlist(...added, ...entries))
      return [...live.items, ...movie.items, ...series.items, ...Object.values(series.m3uEpisodes!).flat()].map(({ id }) => id)
    }
    const before = ids()
    expect(before).toHaveLength(5)
    const [added, ...after] = ids(['group-title="B",Nouvelle chaîne', 'http://a.example/n.ts'])
    expect(before).not.toContain(added)
    expect(after).toEqual(before)
  })

  it('groups episodes by series, whatever the notation and the order', () => {
    const { series } = parseM3u(playlist(
      ['tvg-logo="" group-title="Séries",Les Marées S01E02 - Le retour', 'http://a.example/2.mkv'],
      ['tvg-logo="http://img.example/m.jpg" group-title="Séries",LES MARÉES 1x01', 'http://a.example/1.mkv'],
      ['group-title="Séries",Les  Marées Saison 2 Épisode 1', 'http://a.example/3.mkv'],
      ['group-title="Séries",Приливы S01E01', 'http://a.example/4.mkv'],
    ))
    expect(series.items.map(({ title }) => title)).toEqual(['Les Marées', 'Приливы'])
    expect(series.items[0]).toMatchObject({ poster: 'http://img.example/m.jpg', categoryId: 'séries' })
    expect(series.items[0].url).toBeUndefined()
    const episodes = series.m3uEpisodes![series.items[0].id]
    expect(episodes.map(({ season, number, title }) => [season, number, title])).toEqual([[1, 1, 'Épisode 1'], [1, 2, 'Le retour'], [2, 1, 'Épisode 1']])
    expect(episodes[0]).toMatchObject({ ext: 'mkv', url: 'http://a.example/1.mkv' })
  })

  it('makes a one-episode series of an unrecognized entry', () => {
    const { series } = parseM3u(playlist(['group-title="Séries",Le film de la série', 'http://tv.example/series/u/p/9.mkv']))
    expect(series.items).toHaveLength(1)
    expect(series.m3uEpisodes![series.items[0].id]).toEqual([
      { id: 'xseries9', season: 1, number: 1, title: 'Le film de la série', ext: 'mkv', url: 'http://tv.example/series/u/p/9.mkv' },
    ])
  })

  it('refuses a text without any entry', () => {
    for (const text of ['', '#EXTM3U\r\n', '<!DOCTYPE html><html><body>Welcome</body></html>', '#EXTINF:-1,A\nfile:///c:/a.mkv']) {
      expect(() => parseM3u(text)).toThrow(new AppError('empty_playlist'))
    }
  })
})

describe('with the fake provider', () => {
  let provider: FakeProvider
  beforeAll(async () => { provider = await startFakeProvider() })
  afterAll(() => provider.close())
  const download = async (path: string) => (await fetch(provider.url + path)).text()

  it('reads a whole provider playlist', async () => {
    const sections = parseM3u(await download(`/get.php?username=demo&password=${PASSWORD}&type=m3u_plus`), { fetchedAt: 5 })
    const { live, movie, series } = sections
    expect(live.items).toHaveLength(SIZES.demo.live + 8)
    expect(movie.items).toHaveLength(SIZES.demo.movies + 1)
    expect(Object.values(series.m3uEpisodes!).flat()).toHaveLength(SIZES.demo.series + 2)
    expect([live.fetchedAt, live.orderByName.length]).toEqual([5, live.items.length])

    const find = (title: string) => live.items.filter((item) => item.title === title)
    expect(find('Infos, sport, météo')).toHaveLength(1)
    expect(find('Canal+ Cinema')).toHaveLength(1)
    expect(find('Chaîne numérotée')).toMatchObject([{ number: 42, categoryId: 'groupe extgrp' }])
    expect(find('Chaîne en double')).toHaveLength(1)
    expect(find('Caméra du port')).toHaveLength(1)
    expect(movie.items[0].title).toBe('Galaxy S24')
    expect(live.categories.map(({ name }) => name)).toEqual(expect.arrayContaining(['Русские', 'عربي', 'Infos, Sport & Cie']))

    expect(series.m3uEpisodes![series.items.find(({ title }) => title === 'Les Marées')!.id]).toHaveLength(2)
    expect(series.m3uEpisodes![series.items.find(({ title }) => title === 'La Série sans fin')!.id]).toHaveLength(1_000)
    for (const { items } of Object.values(sections)) expect(new Set(items.map(({ id }) => id)).size).toBe(items.length)
  })

  it('gives the same ids when only the token of the addresses changes', async () => {
    const ids = async (token: string) => {
      const { live, movie, series } = parseM3u(await download(`/playlist/demo.m3u?token=${token}`))
      return [...live.items, ...movie.items, ...series.items, ...Object.values(series.m3uEpisodes!).flat()].map(({ id }) => id)
    }
    expect(await ids('t2')).toEqual(await ids('t1'))
  })
})
