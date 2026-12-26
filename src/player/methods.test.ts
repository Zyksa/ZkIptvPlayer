import { describe, expect, it } from 'vitest'
import { listMethods, type MethodContext } from './methods'

const context = (patch: Partial<MethodContext> = {}): MethodContext => ({ ffmpeg: true, unsupported: false, ...patch })
const list = (kind: 'live' | 'vod', url: string, patch?: Partial<MethodContext>, codecs = {}) =>
  listMethods(kind, { url, ...codecs }, context(patch)).map(({ mode, url }) => `${mode} ${url}`)

describe('ways of playing', () => {
  it('orders them by content', () => {
    const playlist = 'http://a.test/x/INDEX.M3U8?token=1'
    expect(list('live', playlist, { exhaustive: true, unsupported: true })).toEqual([`hls ${playlist}`])

    const film = 'http://a.test/movie/u/p/12.mp4'
    expect(list('vod', film, {}, { videoCodec: 'h264', audioCodec: 'aac' }))
      .toEqual([`direct ${film}`, `remux ${film}`, `h264 ${film}`, 'hls http://a.test/movie/u/p/12.m3u8'])
    expect(list('vod', film, {}, { videoCodec: 'hevc', audioCodec: 'aac' })[0]).toBe(`remux ${film}`)
    expect(list('vod', 'http://a.test/films/x.mkv')).toEqual(['remux http://a.test/films/x.mkv', 'h264 http://a.test/films/x.mkv'])

    expect(list('live', 'http://a.test:8080/sub/live/u/p/3.ts?k=1'))
      .toEqual(['remux http://a.test:8080/sub/live/u/p/3.ts?k=1', 'hls http://a.test:8080/sub/live/u/p/3.m3u8?k=1'])
    expect(list('live', 'http://a.test/u/p/3')).toEqual(['remux http://a.test/u/p/3', 'hls http://a.test/u/p/3.m3u8'])
  })

  it('reads the address itself as a playlist once FFmpeg has refused it', () => {
    const plain = 'http://a.test/channel'
    expect(list('live', plain)).toEqual([`remux ${plain}`])
    expect(list('live', plain, { unsupported: true })).toEqual([`remux ${plain}`, `hls ${plain}`])
    expect(list('live', 'http://a.test/u/p/3', { unsupported: true }))
      .toEqual(['remux http://a.test/u/p/3', 'hls http://a.test/u/p/3', 'hls http://a.test/u/p/3.m3u8'])
  })

  it('starts with the file itself without FFmpeg', () => {
    expect(list('vod', 'http://a.test/x.mkv', { ffmpeg: false })).toEqual(['direct http://a.test/x.mkv'])
    expect(list('live', 'http://a.test/live/u/p/3.ts', { ffmpeg: false }))
      .toEqual(['direct http://a.test/live/u/p/3.ts', 'hls http://a.test/live/u/p/3.m3u8'])
  })

  it('never lists the same thing twice, whatever the address', () => {
    const addresses = ['http://a.test/u/p/3', 'http://a.test/x', 'http://a.test/live/u/p/1.ts', 'not an address', '', 'rtmp://a.test/x']
    for (const url of addresses) for (const ffmpeg of [true, false]) for (const kind of ['live', 'vod'] as const) {
      const all = list(kind, url, { ffmpeg, unsupported: true, exhaustive: true })
      expect(new Set(all).size, url).toBe(all.length)
    }
  })
})
