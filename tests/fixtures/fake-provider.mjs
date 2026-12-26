// @ts-check
// Fake Xtream / M3U provider, on the loopback interface only.
//
// From a test:   const provider = await startFakeProvider()   → provider.url, provider.close()
// On its own:    node tests/fixtures/fake-provider.mjs [--port 15000]   (a free port by default)
//
// The username picks the behaviour, the password is always "zk-secret":
//   demo, huge, empty                         which catalog is served (see SIZES)
//   salon                                     a small catalog with drawn posters, for screenshots
//   badpassword, expired, disabled            what the account check answers
//   html, error500, slow, silent, cut, offline  how every request goes wrong (see FAILURES)
// A failure can be limited to one request:  "error500.get_vod_streams", "cut.playlist", "slow.account".
// Anything after a dash is ignored, which gives each test its own account: "demo-a", "demo-b".
//
// The same usernames work for the three ways in:
//   Xtream         server = provider.url, username, password
//   Xtream link    provider.url/get.php?username=demo&password=zk-secret&type=m3u_plus
//   Plain playlist provider.url/playlist/demo.m3u?token=anything   (stream URLs carry a token, no username)

import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { SHOWCASE_SIZE, SHOWCASE_USERNAME, dressShowcase, showcaseImage } from './showcase.mjs'

export const PASSWORD = 'zk-secret'

/** Number of entries per section. "huge" adds up to 200,000. */
export const SIZES = {
  demo: { live: 3_200, movies: 6_500, series: 1_800 },
  huge: { live: 20_000, movies: 150_000, series: 30_000 },
  empty: { live: 0, movies: 0, series: 0 },
  [SHOWCASE_USERNAME]: SHOWCASE_SIZE,
}

/**
 * - html      200 with a web page instead of data
 * - error500  HTTP 500
 * - slow      right answer after `slowMs` (4 seconds by default)
 * - silent    connection accepted, never an answer
 * - cut       half of the answer, then the connection drops
 * - offline   connection dropped without an answer
 * @typedef {'html' | 'error500' | 'slow' | 'silent' | 'cut' | 'offline'} Failure
 */
/** @type {readonly Failure[]} */
export const FAILURES = ['html', 'error500', 'slow', 'silent', 'cut', 'offline']

/** Known ids, to reach a special entry directly. Live ids start at 1, films and series both start at 100001. */
export const IDS = {
  firstLive: 1,
  /** A film and a series share this id. */
  shared: 100_001,
  /** Series with 1,000 episodes: 20 seasons of 50. */
  longSeries: 100_002,
  /** Film without any detail: `info` is an empty array, as some panels answer. */
  movieWithoutDetail: 100_003,
}
const FIRST_VOD_ID = 100_001

/**
 * @typedef {object} Account
 * @property {string} username
 * @property {{ live: number, movies: number, series: number }} size
 * @property {'active' | 'badpassword' | 'expired' | 'disabled'} state
 * @property {Failure | null} failure
 * @property {string | null} failingAction null: every request fails.
 */

/** @param {string} username @returns {Account | null} null when the username is unknown. */
export function readAccount(username) {
  const match = /^([a-z0-9]+)(?:\.([a-z_]+))?(?:-.*)?$/.exec(username)
  if (!match) return null
  const [, name, action] = match
  /** @type {Account} */
  const account = { username, size: SIZES.demo, state: 'active', failure: null, failingAction: null }
  if (name === 'demo' || name === 'huge' || name === 'empty' || name === SHOWCASE_USERNAME) return { ...account, size: SIZES[name] }
  if (name === 'badpassword' || name === 'expired' || name === 'disabled') return { ...account, state: name }
  const failure = FAILURES.find((candidate) => candidate === name)
  return failure ? { ...account, failure, failingAction: action ?? null } : null
}

// ---------------------------------------------------------------- catalog

const LIVE_CATEGORIES = ['FR| Généralistes', 'FR| Sport', 'FR| Infos', 'FR| Jeunesse', 'UK| Entertainment', 'DE| Sport', 'Русские каналы', 'قنوات عربية', '4K UHD', 'Radio']
const MOVIE_CATEGORIES = ['Nouveautés', 'Action', 'Comédie', 'Drame', 'Science-fiction', 'Documentaires', 'Animation', 'Русские фильмы', 'أفلام عربية', '4K UHD']
const SERIES_CATEGORIES = ['Séries FR', 'Séries VOSTFR', 'Policier', 'Fantastique', 'Mini-séries', 'Русские сериалы', 'مسلسلات']
const CHANNEL_NAMES = ['Canal Horizon', 'Télé Rivage', 'Info Continu', 'Sport Arena', 'Ciné Lumière', 'Planète Bleue', 'Junior Club', 'Musique Live', 'Première Ligne', 'Обзор']
const NOUNS = ['Phare', 'Marée', 'Témoin', 'Forêt', 'Horloger', 'Été', 'Frontière', 'Archipel', 'Naufrage', 'Cœur', 'Hiver', 'Voyageuse', 'Écho', 'Labyrinthe', 'Orage', 'Jardin']
const QUALIFIERS = ['oublié', 'de minuit', 'sans retour', 'du Nord', 'invisible', 'des sables', 'en fuite', 'écarlate', 'perdu', 'des anges', 'de verre', "de l'aube"]
const GENRES = ['Drame', 'Action, Aventure', 'Comédie', 'Science-fiction', 'Policier']

/** @template T @param {readonly T[]} list @param {number} index @returns {T} */
const pick = (list, index) => list[index % list.length]

/** @param {number} index */
function titleAt(index) {
  const base = `${pick(NOUNS, index)} ${pick(QUALIFIERS, Math.floor(index / NOUNS.length))}`
  const round = Math.floor(index / (NOUNS.length * QUALIFIERS.length))
  return round === 0 ? base : `${base} ${round + 1}`
}

/** Providers send ratings as text, as numbers, as "0" and as "N/A". @param {number} index */
function ratingAt(index) {
  if (index % 7 === 1) return 'N/A'
  if (index % 7 === 2) return '0'
  if (index % 7 === 3) return ''
  const value = 3 + ((index * 37) % 68) / 10
  return index % 2 === 0 ? value : value.toFixed(1)
}

/** @param {number} index */
const addedAt = (index) => String(1_700_000_000 + ((index * 7919) % 60_000) * 600)

/** One entry out of 9 has no image, one out of 10 has a dead one. @param {string} origin @param {string} kind @param {number} index */
function imageUrl(origin, kind, index) {
  if (index % 9 === 4) return ''
  return `${origin}/images/${index % 10 === 5 ? 'missing' : kind}/${index}.svg`
}

/** @param {readonly string[]} names @param {number} count */
function categories(names, count) {
  return count === 0 ? [] : names.map((name, index) => ({ category_id: String(index + 1), category_name: name, parent_id: 0 }))
}

/** @param {number} index @param {string} origin */
function liveAt(index, origin) {
  const hasGuide = index % 10 !== 9
  const quality = pick(['HD', 'FHD', '4K', 'SD'], index)
  return {
    num: index + 1,
    name: `${pick(CHANNEL_NAMES, index)} ${Math.floor(index / CHANNEL_NAMES.length) + 1} ${quality}`,
    stream_type: 'live',
    stream_id: IDS.firstLive + index,
    stream_icon: imageUrl(origin, 'live', index),
    epg_channel_id: hasGuide ? `channel-${index + 1}.fr` : null,
    added: addedAt(index),
    category_id: String((index % LIVE_CATEGORIES.length) + 1),
    custom_sid: '',
    tv_archive: 0,
    direct_source: '',
    tv_archive_duration: 0,
  }
}

/** @param {number} index @param {string} origin */
function movieAt(index, origin) {
  return {
    num: index + 1,
    name: `${titleAt(index)} (${1980 + (index % 45)})`,
    stream_type: 'movie',
    stream_id: FIRST_VOD_ID + index,
    stream_icon: imageUrl(origin, 'movie', index),
    rating: ratingAt(index),
    rating_5based: 0,
    added: addedAt(index),
    category_id: String((index % MOVIE_CATEGORIES.length) + 1),
    container_extension: pick(['mkv', 'mp4', 'avi'], index),
    custom_sid: '',
    direct_source: '',
  }
}

/** @param {number} index */
function seriesTitleAt(index) {
  return FIRST_VOD_ID + index === IDS.longSeries ? 'La Série sans fin' : `Les Chroniques : ${titleAt(index)}`
}

/** @param {number} index @param {string} origin */
function seriesAt(index, origin) {
  return {
    num: index + 1,
    name: seriesTitleAt(index),
    series_id: FIRST_VOD_ID + index,
    cover: imageUrl(origin, 'series', index),
    plot: `Résumé de la série « ${seriesTitleAt(index)} ».`,
    cast: 'Camille Aubry, Noé Lambert',
    director: 'Inès Morel',
    genre: pick(GENRES, index),
    releaseDate: `${1990 + (index % 35)}-09-12`,
    last_modified: addedAt(index),
    rating: ratingAt(index),
    rating_5based: 0,
    backdrop_path: [],
    youtube_trailer: '',
    episode_run_time: '45',
    category_id: String((index % SERIES_CATEGORIES.length) + 1),
  }
}

/** @param {number} index */
function episodesOf(index) {
  const seriesId = FIRST_VOD_ID + index
  const [seasons, perSeason] = seriesId === IDS.longSeries ? [20, 50] : [2, 8]
  return Array.from({ length: seasons * perSeason }, (_, position) => ({
    id: String(seriesId * 10_000 + position + 1),
    season: Math.floor(position / perSeason) + 1,
    number: (position % perSeason) + 1,
  }))
}

/** @param {number} season @param {number} number */
const episodeCode = (season, number) => `S${String(season).padStart(2, '0')}E${String(number).padStart(2, '0')}`

/** @param {number} id @param {{ movies: number }} size @param {string} origin */
function movieInfo(id, size, origin) {
  const index = id - FIRST_VOD_ID
  if (id === IDS.movieWithoutDetail || !(index >= 0 && index < size.movies)) return { info: [], movie_data: [] }
  const movie = movieAt(index, origin)
  return {
    info: {
      movie_image: movie.stream_icon,
      backdrop_path: [`${origin}/images/backdrop/${index}.svg`],
      plot: `Résumé du film « ${movie.name} ».`,
      cast: 'Camille Aubry, Noé Lambert',
      director: 'Inès Morel',
      genre: pick(GENRES, index),
      releasedate: `${1980 + (index % 45)}-03-08`,
      rating: movie.rating,
      duration_secs: 6_300,
      duration: '01:45:00',
      video: { codec_name: pick(['h264', 'hevc'], index), width: 1920, height: 1080 },
      audio: { codec_name: pick(['ac3', 'aac', 'eac3'], index), channels: 6 },
    },
    movie_data: {
      stream_id: id,
      name: movie.name,
      added: movie.added,
      category_id: movie.category_id,
      container_extension: movie.container_extension,
      custom_sid: '',
      direct_source: '',
    },
  }
}

/** @param {number} id @param {{ series: number }} size @param {string} origin */
function seriesInfo(id, size, origin) {
  const index = id - FIRST_VOD_ID
  if (!(index >= 0 && index < size.series)) return { seasons: [], info: [], episodes: [] }
  const { num: _num, series_id: _id, ...info } = seriesAt(index, origin)
  /** @type {Record<string, object[]>} */
  const episodes = {}
  for (const { id: episodeId, season, number } of episodesOf(index)) {
    const list = (episodes[season] ??= [])
    list.push({
      id: episodeId,
      episode_num: number,
      title: `${info.name} - ${episodeCode(season, number)} - ${titleAt(number * season)}`,
      container_extension: 'mkv',
      info: { duration_secs: 2_700, duration: '00:45:00', plot: `Résumé de l'épisode ${number}.`, movie_image: imageUrl(origin, 'episode', number) },
      custom_sid: '',
      added: info.last_modified,
      season,
      direct_source: '',
    })
  }
  return {
    seasons: Object.entries(episodes).map(([season, list]) => ({
      id: Number(season),
      season_number: Number(season),
      name: `Saison ${season}`,
      episode_count: list.length,
      cover: info.cover,
    })),
    info,
    episodes,
  }
}

/** @param {string} text */
const base64 = (text) => Buffer.from(text, 'utf8').toString('base64')

/** Hour-long programs, starting with the one on air now. @param {number} id @param {number} limit @param {{ live: number }} size */
function shortEpg(id, limit, size) {
  const index = id - IDS.firstLive
  if (!(index >= 0 && index < size.live) || index % 10 === 9) return { epg_listings: [] }
  const hour = Math.floor(Date.now() / 3_600_000) * 3_600
  return {
    epg_listings: Array.from({ length: Math.min(limit, 12) }, (_, position) => {
      const start = hour + position * 3_600
      /** @param {number} seconds */
      const text = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 19).replace('T', ' ')
      return {
        id: String(id * 100 + position),
        epg_id: '1',
        title: base64(pick(['Le journal de l’été', 'Météo', 'Grand débat : l’école', 'Фильм недели', 'نشرة الأخبار'], index + position)),
        lang: 'fr',
        start: text(start),
        end: text(start + 3_600),
        description: base64(`Programme n° ${position + 1}, présenté en direct.`),
        channel_id: `channel-${index + 1}.fr`,
        start_timestamp: String(start),
        stop_timestamp: String(start + 3_600),
      }
    }),
  }
}

// ---------------------------------------------------------------- playlists

/** Entries that real playlists contain and that break naive parsers. @param {string} origin */
function trickyEntries(origin) {
  const cdn = `${origin}/hls`
  return [
    `#EXTINF:-1 tvg-id="infos.fr" tvg-name="Infos, sport, météo" tvg-logo="${origin}/images/live/1.svg" group-title="Infos, Sport & Cie",Infos, sport, météo`,
    `${cdn}/infos/index.m3u8`,
    '#EXTINF:-1 tvg-id="" tvg-logo="" group-title="Русские",Первый канал',
    `${cdn}/ru-1/index.m3u8`,
    '#EXTINF:-1 tvg-id="" tvg-logo="" group-title="عربي",قناة الأخبار',
    `${cdn}/ar-1/index.m3u8`,
    '#EXTINF:-1 group-title="Séries FR",Les Marées S01E01',
    `${cdn}/marees/1.mkv`,
    '#EXTINF:-1 group-title="Séries FR",Les Marées S01E02',
    `${cdn}/marees/2.mkv`,
    '#EXTINF:-1 group-title="Films",Galaxy S24',
    `${cdn}/films/galaxy-s24.mp4`,
    '#EXTINF:-1 group-title="Divertissement",Canal+ Cinema',
    `${origin}/live/playlist/${PASSWORD}/900001.ts`,
    '#EXTINF:-1 tvg-chno="42",Chaîne numérotée',
    '#EXTGRP:Groupe EXTGRP',
    `${cdn}/chno/index.m3u8`,
    '#EXTINF:-1 group-title="Flux divers",Caméra du port',
    'rtmp://127.0.0.1/live/port',
    '#EXTINF:-1 group-title="Flux divers",Multicast',
    'udp://@239.0.0.1:1234',
    '#EXTINF:-1 group-title="Flux divers",Chaîne en double',
    `${cdn}/double/index.m3u8`,
    '#EXTINF:-1 group-title="Flux divers",Chaîne en double',
    `${cdn}/double/index.m3u8`,
  ]
}

/**
 * Tricky entries, then every channel, film and episode. The series section
 * lists as many episodes as the account has series, starting with the first ones.
 * @param {Account} account @param {string} origin
 * @param {(kind: 'live' | 'movie' | 'series', id: string, ext: string) => string} streamUrl
 */
function playlist({ size }, origin, streamUrl) {
  if (size.live + size.movies + size.series === 0) return '#EXTM3U\r\n'
  const lines = ['#EXTM3U', ...trickyEntries(origin)]
  /** @param {string} id @param {string} logo @param {string} group @param {string} title @param {string} url */
  const add = (id, logo, group, title, url) => {
    lines.push(`#EXTINF:-1 tvg-id="${id}" tvg-name="${title}" tvg-logo="${logo}" group-title="${group}",${title}`, url)
  }
  for (let index = 0; index < size.live; index++) {
    const live = liveAt(index, origin)
    add(live.epg_channel_id ?? '', live.stream_icon, pick(LIVE_CATEGORIES, index), live.name, streamUrl('live', String(live.stream_id), 'ts'))
  }
  for (let index = 0; index < size.movies; index++) {
    const movie = movieAt(index, origin)
    add('', movie.stream_icon, pick(MOVIE_CATEGORIES, index), movie.name, streamUrl('movie', String(movie.stream_id), movie.container_extension))
  }
  let episodesLeft = size.series
  for (let index = 0; episodesLeft > 0; index++) {
    const cover = imageUrl(origin, 'series', index)
    for (const episode of episodesOf(index).slice(0, episodesLeft)) {
      const title = `${seriesTitleAt(index)} ${episodeCode(episode.season, episode.number)}`
      add('', cover, pick(SERIES_CATEGORIES, index), title, streamUrl('series', episode.id, 'mkv'))
      episodesLeft -= 1
    }
  }
  return lines.join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------- server

/** @param {Account} account @param {boolean} accepted @param {URL} origin */
function accountStatus(account, accepted, origin) {
  if (!accepted) return { user_info: { auth: 0 } }
  const now = Math.floor(Date.now() / 1000)
  const expired = account.state === 'expired'
  return {
    user_info: {
      username: account.username,
      password: PASSWORD,
      message: '',
      auth: 1,
      status: expired ? 'Expired' : account.state === 'disabled' ? 'Disabled' : 'Active',
      exp_date: String(now + (expired ? -86_400 : 180 * 86_400)),
      is_trial: '0',
      active_cons: '0',
      created_at: '1700000000',
      max_connections: '2',
      allowed_output_formats: ['m3u8', 'ts', 'rtmp'],
    },
    server_info: {
      url: origin.hostname,
      port: origin.port,
      https_port: '443',
      server_protocol: 'http',
      rtmp_port: '8880',
      timezone: 'Europe/Paris',
      timestamp_now: now,
      time_now: new Date(now * 1000).toISOString().slice(0, 19).replace('T', ' '),
    },
  }
}

/** Filters a list by `category_id`, like the real API. @template {{ category_id: string }} T @param {T[]} items @param {string | null} categoryId */
const inCategory = (items, categoryId) => (categoryId ? items.filter((item) => item.category_id === categoryId) : items)

/** @param {string} action @param {URLSearchParams} params @param {Account} account @param {string} origin */
function catalogAnswer(action, params, { size }, origin) {
  const answer = plainAnswer(action, params, size, origin)
  return size === SHOWCASE_SIZE ? dressShowcase(action, answer, origin, FIRST_VOD_ID) : answer
}

/** @param {string} action @param {URLSearchParams} params @param {Account['size']} size @param {string} origin */
function plainAnswer(action, params, size, origin) {
  /** @template T @param {number} count @param {(index: number, origin: string) => T} build */
  const list = (count, build) => Array.from({ length: count }, (_, index) => build(index, origin))
  const categoryId = params.get('category_id')
  switch (action) {
    case 'get_live_categories': return categories(LIVE_CATEGORIES, size.live)
    case 'get_vod_categories': return categories(MOVIE_CATEGORIES, size.movies)
    case 'get_series_categories': return categories(SERIES_CATEGORIES, size.series)
    case 'get_live_streams': return inCategory(list(size.live, liveAt), categoryId)
    case 'get_vod_streams': return inCategory(list(size.movies, movieAt), categoryId)
    case 'get_series': return inCategory(list(size.series, seriesAt), categoryId)
    case 'get_vod_info': return movieInfo(Number(params.get('vod_id')), size, origin)
    case 'get_series_info': return seriesInfo(Number(params.get('series_id')), size, origin)
    case 'get_short_epg': return shortEpg(Number(params.get('stream_id')), Number(params.get('limit')) || 4, size)
    default: return []
  }
}

/** @param {string} pathname */
function image(pathname) {
  const match = /^\/images\/(live|movie|series|episode|backdrop)\/(\d+)\.svg$/.exec(pathname)
  if (!match) return null
  const [width, height] = match[1] === 'live' ? [200, 200] : match[1] === 'backdrop' || match[1] === 'episode' ? [640, 360] : [300, 450]
  const hue = (Number(match[2]) * 47) % 360
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="hsl(${hue} 45% 35%)"/></svg>`
}

/** @typedef {{ username: string, action: string }} LoggedRequest */

/** @param {{ port?: number, slowMs?: number }} [options] Port 0, the default, takes a free one. */
export async function startFakeProvider({ port = 0, slowMs = 4_000 } = {}) {
  /** @type {LoggedRequest[]} */
  const requests = []
  /** @type {Map<string, Failure>} */
  const forcedFailures = new Map()

  /** @param {import('node:http').ServerResponse} res @param {Failure | null} failure @param {string} type @param {() => string} body */
  function answer(res, failure, type, body) {
    if (failure === 'offline') return void res.destroy()
    if (failure === 'silent') return
    if (failure === 'error500') return void res.writeHead(500, { 'Content-Type': 'text/plain' }).end('Internal Server Error')
    if (failure === 'html') {
      return void res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<!DOCTYPE html><html><body><h1>Welcome to nginx!</h1></body></html>')
    }
    const bytes = Buffer.from(body(), 'utf8')
    const headers = { 'Content-Type': type, 'Content-Length': bytes.length }
    if (failure === 'cut') {
      res.writeHead(200, headers)
      res.write(bytes.subarray(0, Math.floor(bytes.length / 2)), () => res.destroy())
      return
    }
    if (failure === 'slow') {
      const timer = setTimeout(() => res.writeHead(200, headers).end(bytes), slowMs)
      res.on('close', () => clearTimeout(timer))
      return
    }
    res.writeHead(200, headers).end(bytes)
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`)
    const plainPlaylist = /^\/playlist\/([^/]+)\.m3u8?$/.exec(url.pathname)
    const isApi = url.pathname === '/player_api.php'

    if (!isApi && !plainPlaylist && url.pathname !== '/get.php') {
      const svg = image(url.pathname) ?? showcaseImage(url.pathname)
      if (svg) res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end(svg)
      else res.writeHead(404).end()
      return
    }

    const username = plainPlaylist ? decodeURIComponent(plainPlaylist[1]) : url.searchParams.get('username') ?? ''
    const action = isApi ? url.searchParams.get('action') || 'account' : 'playlist'
    requests.push({ username, action })

    const account = readAccount(username)
    const accepted = account !== null && account.state !== 'badpassword' && (plainPlaylist !== null || url.searchParams.get('password') === PASSWORD)
    const planned = account && (account.failingAction === null || account.failingAction === action) ? account.failure : null
    const failure = forcedFailures.get(username) ?? planned

    if (isApi) {
      // Real panels answer any action of a refused account with its status.
      const refused = !account || !accepted || account.state !== 'active'
      answer(res, failure, 'application/json', () => JSON.stringify(
        refused || action === 'account'
          ? accountStatus(account ?? { username, size: SIZES.empty, state: 'badpassword', failure: null, failingAction: null }, accepted, url)
          : catalogAnswer(action, url.searchParams, account, url.origin),
      ))
      return
    }
    if (!account || !accepted || account.state !== 'active') {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden')
      return
    }
    const token = url.searchParams.get('token') ?? 'none'
    answer(res, failure, 'audio/x-mpegurl; charset=utf-8', () => playlist(account, url.origin, (kind, id, ext) => (
      plainPlaylist
        ? `${url.origin}/files/${kind}-${id}.${ext}?token=${encodeURIComponent(token)}`
        : `${url.origin}/${kind}/${encodeURIComponent(username)}/${PASSWORD}/${id}.${ext}`
    )))
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(undefined))
  })
  const address = /** @type {import('node:net').AddressInfo} */ (server.address())

  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    /** Catalog requests received, oldest first. Images are left out. */
    requests,
    /**
     * Breaks or repairs an account while a test runs, e.g. `setFailure('demo-a', 'offline')`.
     * null goes back to what the username asks for.
     * @param {string} username @param {Failure | null} failure
     */
    setFailure(username, failure) {
      if (failure) forcedFailures.set(username, failure)
      else forcedFailures.delete(username)
    },
    /** @returns {Promise<void>} */
    close() {
      return new Promise((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      })
    },
  }
}

/** @typedef {Awaited<ReturnType<typeof startFakeProvider>>} FakeProvider */

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '0' } } })
  const provider = await startFakeProvider({ port: Number(values.port) })
  console.log(`Faux fournisseur : ${provider.url}  (utilisateur « demo », mot de passe « ${PASSWORD} »)`)
}
