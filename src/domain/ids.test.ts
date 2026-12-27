import { describe, expect, it } from 'vitest'
import { hashText, m3uItemId, m3uSeriesId, mediaKey, parseXtreamStreamUrl, playlistPathAccess } from './ids'

describe('playlistPathAccess', () => {
  it.each(['m3u_plus', 'm3u', 'm3u8', 'ts', 'hls', 'mpegts', 'm3u_plus/'])('reads the login and the password before /%s', (type) => {
    expect(playlistPathAccess(`http://tv.example/playlist/me%40mail.fr/zk-secret/${type}`)).toEqual({ username: 'me@mail.fr', password: 'zk-secret' })
  })

  it.each([
    'http://tv.example/get.php?username=u&password=p&type=m3u_plus', 'http://tv.example/playlist/demo.m3u', 'http://tv.example/playlist/films/sport/france.m3u',
    'http://tv.example/playlist/films/action/2024', 'https://drive.google.com/uc?export=download&id=A', 'http://tv.example/listes/films/sport/m3u', 'not a url',
  ])('finds none in %s', (url) => { expect(playlistPathAccess(url)).toBeNull() })
})

describe('mediaKey', () => {
  it('keeps a movie and a series with the same id apart', () => {
    expect(mediaKey('movie', '12')).toBe('movie:12')
    expect(mediaKey('series', '12')).toBe('series:12')
  })

  it('includes the series in an episode key, and refuses an episode without one', () => {
    expect(mediaKey('episode', '345', '12')).toBe('episode:12:345')
    expect(() => mediaKey('episode', '345')).toThrow()
  })
})

describe('hashText', () => {
  it('is stable, compact and free of collisions on a large set', () => {
    expect(hashText('ZkPlayer')).toBe(hashText('ZkPlayer'))
    const hashes = new Set(Array.from({ length: 100_000 }, (_, i) => hashText(`/stream/${i}|Titre ${i}`)))
    expect(hashes.size).toBe(100_000)
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-z]{1,11}$/)
  })
})

describe('parseXtreamStreamUrl', () => {
  it('reads the three long forms', () => {
    expect(parseXtreamStreamUrl('http://tv.example:8080/live/user/pass/12.ts')).toEqual({
      origin: 'http://tv.example:8080', username: 'user', kind: 'live', id: '12', ext: 'ts',
    })
    expect(parseXtreamStreamUrl('https://tv.example/movie/user/pass/7.MKV')).toMatchObject({ kind: 'movie', id: '7', ext: 'mkv' })
    expect(parseXtreamStreamUrl('http://tv.example/series/user/pass/99.mp4?x=1')).toMatchObject({ kind: 'series', id: '99' })
  })

  it('reads the short live form', () => {
    expect(parseXtreamStreamUrl('http://tv.example/user/pass/12')).toEqual({
      origin: 'http://tv.example', username: 'user', kind: 'live', id: '12',
    })
  })

  it('accepts the double slash saved by version 1 and decodes the username', () => {
    expect(parseXtreamStreamUrl('http://tv.example:80//series/me%40mail.fr/p%2Fw/5.mp4')).toMatchObject({
      origin: 'http://tv.example', username: 'me@mail.fr', kind: 'series', id: '5',
    })
  })

  it('rejects everything else', () => {
    for (const url of [
      '', 'nonsense', 'udp://@239.0.0.1:1234', 'file:///movie/user/pass/7.mkv',
      'http://tv.example/hls/news.m3u8', 'http://tv.example/hls/news/1.m3u8',
      'http://tv.example/live/user/pass/news.ts', 'http://tv.example/constructor/user/pass/1.ts',
    ]) expect(parseXtreamStreamUrl(url), url).toBeNull()
  })
})

describe('m3uItemId', () => {
  const playlist = (password: string, token: string) => [
    { url: `http://tv.example/live/user/${password}/12.ts`, title: 'Info 24' },
    { url: `http://tv.example/movie/user/${password}/12.mkv`, title: 'Le Phare' },
    { url: `http://tv.example/user/${password}/13`, title: 'Sport 1' },
    { url: `http://cdn.example/hls/news/index.m3u8?token=${token}`, title: 'News' },
    { url: 'udp://@239.0.0.1:1234', title: 'Русский канал' },
  ]
  const ids = (entries: { url: string; title: string }[]) => entries.map((entry) => m3uItemId(entry.url, entry.title))

  it('does not change when the playlist gains a first line', () => {
    const before = ids(playlist('secret', 'a'))
    const after = ids([{ url: 'http://tv.example/live/user/secret/1.ts', title: 'Nouvelle chaîne' }, ...playlist('secret', 'a')])
    expect(after.slice(1)).toEqual(before)
  })

  it('does not change when the password or the token changes', () => {
    expect(ids(playlist('new-password', 'b'))).toEqual(ids(playlist('secret', 'a')))
  })

  it('gives distinct entries distinct ids', () => {
    const all = ids(playlist('secret', 'a'))
    expect(new Set(all).size).toBe(all.length)
    expect(all.slice(0, 3)).toEqual(['xlive12', 'xmovie12', 'xlive13'])
  })

  it('ignores case and spacing in the title, not its content', () => {
    const url = 'http://cdn.example/a.mp4'
    expect(m3uItemId(url, '  Le   PHARE ')).toBe(m3uItemId(url, 'le phare'))
    expect(m3uItemId(url, 'Le Phare 2')).not.toBe(m3uItemId(url, 'Le Phare'))
  })
})

describe('m3uSeriesId', () => {
  it('groups spellings of one title and separates alphabets', () => {
    expect(m3uSeriesId('Les  Marées')).toBe(m3uSeriesId('les marées'))
    expect(m3uSeriesId('Приливы')).not.toBe(m3uSeriesId('مد وجزر'))
  })
})
