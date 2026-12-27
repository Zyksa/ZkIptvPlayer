import type { MediaKey, MediaKind, SectionKind } from '@/contracts'

const XTREAM_KINDS: Record<string, SectionKind> = { live: 'live', movie: 'movie', series: 'series' }

export function mediaKey(kind: MediaKind, id: string, seriesId?: string): MediaKey {
  if (kind !== 'episode') return `${kind}:${id}`
  if (!seriesId) throw new Error('An episode key needs its series id')
  return `episode:${seriesId}:${id}`
}

/** Synchronous 53-bit fingerprint (cyrb53), in base 36. Not a cryptographic hash. */
export function hashText(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

function normalizeTitle(title: string): string {
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Path only: query strings often carry a token that changes on every download. */
function pathOf(url: string): string {
  try {
    return new URL(url).pathname
  } catch {
    return url.split(/[?#]/)[0]
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Stable id of an M3U entry, independent of its position and of the password.
 * Two identical entries get the same id: the parser adds "~2", "~3"… in file order.
 */
export function m3uItemId(url: string, title: string): string {
  const stream = parseXtreamStreamUrl(url)
  if (stream) return `x${stream.kind}${stream.id}`
  return `h${hashText(`${pathOf(url)}|${normalizeTitle(title)}`)}`
}

/** Recognizes /live|movie|series/<user>/<password>/<id>.<ext> and the short form /<user>/<password>/<id>. */
export function parseXtreamStreamUrl(
  url: string,
): { origin: string; username: string; kind: SectionKind; id: string; ext?: string } | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

  // Empty segments are dropped: version 1 saved some URLs with a double slash after the host.
  const segments = parsed.pathname.split('/').filter(Boolean)

  if (segments.length === 3) {
    const [username, , id] = segments
    if (!/^\d+$/.test(id)) return null
    return { origin: parsed.origin, username: safeDecode(username), kind: 'live', id }
  }

  if (segments.length !== 4 || !Object.hasOwn(XTREAM_KINDS, segments[0])) return null
  const file = /^(\d+)(?:\.([a-z0-9]{1,6}))?$/i.exec(segments[3])
  if (!file) return null
  const [, id, ext] = file
  return {
    origin: parsed.origin,
    username: safeDecode(segments[1]),
    kind: XTREAM_KINDS[segments[0]],
    id,
    ...(ext ? { ext: ext.toLowerCase() } : {}),
  }
}

/** Login and password of a playlist address of the form /playlist/<user>/<password>/<type>, without any parameter. */
export function playlistPathAccess(url: string): { username: string; password: string } | null {
  // The type is a fixed word: "/playlist/films/action/2024" names folders, not a login.
  const found = /\/playlist\/([^/]+)\/([^/]+)\/(?:m3u\w*|ts|hls|mpegts)\/?$/i.exec(pathOf(url))
  return found && { username: safeDecode(found[1]), password: safeDecode(found[2]) }
}

export function m3uSeriesId(seriesTitle: string): string {
  return `s${hashText(normalizeTitle(seriesTitle))}`
}
