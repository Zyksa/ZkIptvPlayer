import { describe, expect, it } from 'vitest'
import { parseM3u } from '@/domain/m3u'
import { playlistMedia } from './v1-playlist'

/** How version 1 turned the name of a group into an id. */
const oldGroupId = (name: string) =>
  name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'general'

describe('an entry of a version 1 playlist', () => {
  const urls = [
    ...['live', 'movie', 'series'].map((folder) => `http://tv.example/${folder}/u/p/1.ts`),
    ...['5', '5.ts', '5.m3u8', '5.mkv'].map((file) => `http://tv.example/u/p/${file}`),
    ...['a.ts', 'a.m3u8', 'a.mkv', 'stream', 'vod/a', 'films/a', 'seasons/a', 'episode/a'].map((path) => `http://cdn.example/x/${path}`),
  ]
  const titles = ['Le Phare', 'Les Marées S01E02', 'Les Marées S01E02 - Tom &amp; Jerry']
  const groups = ['Divers', 'Films, VF', 'Séries FR', 'Se\u0301ries', 'TV-Shows', 'Box-Office', 'Cinéma', 'SPORT UHD', 'VOD | 4K']

  it.each(urls)('%s gets the kind and the id the current parser gives', (url) => {
    for (const title of titles) {
      for (const group of groups) {
        const sections = parseM3u(`#EXTINF:-1 group-title="${group}",${title}\n${url}`)
        const [kind] = (['live', 'movie', 'series'] as const).filter((name) => sections[name].items.length > 0)
        const [series] = Object.entries(sections.series.m3uEpisodes!)
        const expected = series ? `episode:${series[0]}:${series[1][0].id}` : `${kind}:${sections[kind].items[0].id}`
        expect(playlistMedia(url, title.replace('&amp;', '&'), oldGroupId(group)).key, `${title} / ${group}`).toBe(expected)
      }
    }
  })
})
