// What version 1 left in the browser: same keys, same objects, built from what the fake provider
// answers in the way version 1 built them from what a real one answered.
//
//   const v1 = await openV1Xtream(provider.url, 'demo-a')      or openV1Playlist(url)
//   v1.movie('100001'), v1.series('100002'), v1.episode(…)     what its lists contain
//   await writeV1(page, appUrl, { zkplayer_favorites: […] })   before the application is opened
//
// Nothing here comes from the code that converts these data: it would only prove that it agrees with itself.

import type { Page } from '@playwright/test'
import { PASSWORD } from './fake-provider.mjs'

/** An entry of the favourites, of a folder, or the video of a history entry. */
export interface MediaV1 {
  id: string
  title: string
  streamUrl: string
  type: 'live' | 'movie' | 'series'
  icon?: string
  poster?: string
  duration?: number
  categoryId?: string
  seriesId?: number
  seasonNum?: number
  episodeNum?: number
  episodeTitle?: string
  containerExtension?: string
  nextEpisode?: MediaV1
  nextEpisodeLabel?: 'Épisode suivant' | 'Saison suivante'
}

export const watchedV1 = (media: MediaV1, currentTime: number, duration: number, lastWatched: number) => (
  { id: media.id, media, currentTime, duration, lastWatched }
)

export const SETTINGS_V1 = {
  hardwareAcceleration: true, accelApi: 'direct3d11', audioPassthrough: false, dolbyDecodersEnabled: true, fastSeek: true,
  seekStepSeconds: 10, bufferSizeMb: 64, autoPlayNextEpisode: true, customTitlebar: true,
}

// ---------------------------------------------------------------- Xtream account

interface Stream { stream_id: number; name: string; stream_icon: string; category_id: string; container_extension: string }
interface Series { series_id: number; name: string; cover: string; category_id: string }
interface Episode { id: string; episode_num: number; title: string; container_extension: string; info: { duration_secs: number } }

export async function openV1Xtream(server: string, username: string) {
  const ask = async <T>(action: string, params = ''): Promise<T> => (
    await fetch(`${server}/player_api.php?username=${username}&password=${PASSWORD}&action=${action}${params}`)).json() as Promise<T>
  const [channels, movies, seriesList] = await Promise.all([
    ask<Stream[]>('get_live_streams'), ask<Stream[]>('get_vod_streams'), ask<Series[]>('get_series'),
  ])
  const address = (kind: string, id: number | string, ext: string) => `${server}/${kind}/${username}/${PASSWORD}/${id}.${ext}`

  return {
    /** The address was kept as it had been typed. */
    session: { mode: 'xtream', xtreamCreds: { serverUrl: `${server}/`, username, password: PASSWORD }, rememberMe: true },

    live(id: number): MediaV1 {
      const channel = channels.find(({ stream_id }) => stream_id === id)!
      return { id: `live_${id}`, title: channel.name, streamUrl: address('live', id, 'ts'), type: 'live', icon: channel.stream_icon, categoryId: channel.category_id }
    },
    movie(id: number, duration?: number): MediaV1 {
      const movie = movies.find(({ stream_id }) => stream_id === id)!
      const ext = movie.container_extension
      return {
        id: `movie_${id}`, title: movie.name, streamUrl: address('movie', id, ext), type: 'movie', poster: movie.stream_icon,
        containerExtension: ext, categoryId: movie.category_id, duration,
      }
    },
    /** A whole series had no address. */
    series(id: number): MediaV1 {
      const series = seriesList.find(({ series_id }) => series_id === id)!
      return { id: `series_${id}`, title: series.name, streamUrl: '', type: 'series', poster: series.cover, categoryId: series.category_id, seriesId: id }
    },
    /** All the episodes: each one held the next one, which held the next one, down to the last. */
    async episodes(seriesId: number): Promise<MediaV1[]> {
      const series = seriesList.find(({ series_id }) => series_id === seriesId)!
      const detail = await ask<{ episodes: Record<string, Episode[]> }>('get_series_info', `&series_id=${seriesId}`)
      const all = Object.entries(detail.episodes).flatMap(([season, list]) => list.map((episode) => ({ season: Number(season), episode })))
      const chain: MediaV1[] = []
      for (const { season, episode } of all.reverse()) {
        const next: MediaV1 | undefined = chain[0]
        chain.unshift({
          id: `series_${seriesId}_e${episode.id}`,
          title: `${series.name} - S${season}E${episode.episode_num}: ${episode.title}`,
          streamUrl: address('series', episode.id, episode.container_extension),
          type: 'series', poster: series.cover, containerExtension: episode.container_extension, categoryId: series.category_id,
          seriesId, seasonNum: season, episodeNum: episode.episode_num, episodeTitle: episode.title, duration: episode.info.duration_secs,
          ...(next ? { nextEpisode: next, nextEpisodeLabel: next.seasonNum === season ? 'Épisode suivant' : 'Saison suivante' } : {}),
        })
      }
      return chain
    },
  }
}

// ---------------------------------------------------------------- playlist

/** Entries were numbered in the order of the file, and a title started at the first comma of the line. */
export async function openV1Playlist(playlistUrl: string, name: string) {
  const text = await (await fetch(playlistUrl)).text()
  const entries: { position: number; title: string; url: string; logo: string; group: string }[] = []
  let meta: { title: string; logo: string; group: string } | null = null
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#EXTINF:')) {
      const attribute = (key: string) => new RegExp(`${key}="([^"]*)"`, 'i').exec(line)?.[1] ?? ''
      meta = { title: line.slice(line.indexOf(',') + 1).trim(), logo: attribute('tvg-logo'), group: attribute('group-title') || 'Général' }
    } else if (/^https?:\/\//.test(line) && meta) {
      entries.push({ position: entries.length + 1, url: line, ...meta })
      meta = null
    }
  }
  const categoryId = (group: string) => group.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'general'
  const find = (url: string) => {
    const entry = entries.find((candidate) => candidate.url.includes(url))
    if (!entry) throw new Error(`No playlist entry for ${url}`)
    return entry
  }

  return {
    session: { mode: 'm3u', m3uCreds: { playlistUrl, name }, rememberMe: true },
    /** The parsed file, addresses included, went into IndexedDB. */
    catalog: {
      liveCategories: [], vodCategories: [], seriesCategories: [], movies: [], series: [],
      liveChannels: entries.map(({ position, title, url, logo, group }) => ({
        num: position, name: title, stream_type: 'live', stream_id: position, stream_icon: logo, category_id: categoryId(group), streamUrl: url,
      })),
    },
    /** `url`: enough of the address to recognize the entry. */
    live(url: string): MediaV1 {
      const entry = find(url)
      return { id: `live_${entry.position}`, title: entry.title, streamUrl: entry.url, type: 'live', icon: entry.logo, categoryId: categoryId(entry.group) }
    },
    movie(url: string): MediaV1 {
      const entry = find(url)
      return {
        id: `movie_${entry.position}`, title: entry.title, streamUrl: entry.url, type: 'movie', poster: entry.logo,
        containerExtension: entry.url.endsWith('.mkv') ? 'mkv' : 'mp4', categoryId: categoryId(entry.group),
      }
    },
    /** Each episode was a series of its own. */
    series(url: string): MediaV1 {
      const entry = find(url)
      return { id: `series_${entry.position}`, title: entry.title, streamUrl: entry.url, type: 'series', poster: entry.logo, categoryId: categoryId(entry.group), seriesId: entry.position }
    },
  }
}

// ---------------------------------------------------------------- browser

/** Leaves these data in the browser, and the parsed playlist when there is one, without opening the application. */
export async function writeV1(page: Page, appUrl: string, values: Record<`zkplayer_${string}`, unknown>, playlist?: unknown) {
  await page.goto(`${appUrl}/logo.svg`)
  await page.evaluate(async ([entries, catalog]) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value)
    if (!catalog) return
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('zkplayer_catalog_cache', 1)
      request.onupgradeneeded = () => request.result.createObjectStore('catalogs')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise((resolve, reject) => {
      const transaction = database.transaction('catalogs', 'readwrite')
      transaction.objectStore('catalogs').put({ timestamp: Date.now(), data: catalog }, 'm3u')
      transaction.oncomplete = resolve
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()
  }, [Object.fromEntries(Object.entries(values).map(([key, value]) => [key, JSON.stringify(value)])), playlist ?? null] as const)
}
