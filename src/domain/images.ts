import { playlistPathAccess } from './ids'

export interface ImageOptions {
  /** Server chosen by the user, as an address or a host. Its images are accepted even on a private network. */
  allowedHost?: string
  /** Displayed width in physical pixels. */
  width?: number
  /** Username and password of the account, see `accountSecrets`. */
  secrets?: readonly string[]
}

const TMDB_WIDTHS = [92, 154, 185, 342, 500, 780, 1280]

/**
 * Address to give to an <img>, or null when it must not be loaded.
 * A redirection or a public name that resolves to a private address cannot be seen from here.
 */
export function safeImageUrl(url: string | null | undefined, { allowedHost, width, secrets = [] }: ImageOptions = {}): string | null {
  const parsed = url ? parseUrl(url.trim()) : null
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return null
  if (parsed.username || parsed.password || containsSecret(parsed.href, secrets)) return null
  if (!isPublicHost(hostName(parsed)) && !isAllowed(parsed, allowedHost)) return null

  if (width && /(?:^|\.)(?:tmdb|themoviedb)\.org$/.test(hostName(parsed))) {
    const size = TMDB_WIDTHS.find((candidate) => candidate >= width) ?? TMDB_WIDTHS[TMDB_WIDTHS.length - 1]
    parsed.pathname = parsed.pathname.replace(/^\/t\/p\/[^/]+\//, `/t/p/w${size}/`)
  }
  return parsed.href
}

/** Texts that identify an account and must not travel in an image address. */
export function accountSecrets(
  account: { kind: 'xtream'; username: string; password?: string } | { kind: 'm3u'; url?: string },
): string[] {
  if (account.kind === 'xtream') return [account.username, account.password ?? ''].filter(Boolean)
  const url = account.url ? parseUrl(account.url) : null
  if (!url) return []
  const secrets = ['username', 'password', 'user', 'pass', 'token', 'key'].map((name) => url.searchParams.get(name) ?? '')
  const inPath = playlistPathAccess(url.href)
  return [...secrets, safeDecode(url.username), safeDecode(url.password), inPath?.username ?? '', inPath?.password ?? ''].filter(Boolean)
}

/**
 * True when the path, the query or the user part of `url` contains one of the texts as a whole word.
 * The host is left out: "demo" may well be the username used on demo.example.
 */
export function containsSecret(url: string, secrets: readonly string[]): boolean {
  if (secrets.length === 0) return false
  const authority = url.indexOf('://') + 3
  const pathStart = url.indexOf('/', authority)
  const at = url.lastIndexOf('@', pathStart < 0 ? url.length : pathStart)
  const raw = (at > authority ? url.slice(authority, at) : '') + (pathStart < 0 ? '' : url.slice(pathStart))
  const decoded = raw.includes('%') ? safeDecode(raw) : raw
  return secrets.some((secret) => hasWord(decoded, secret) || (decoded !== raw && hasWord(raw, secret)))
}

const isWordCharacter = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}]/u.test(character)

function hasWord(text: string, word: string): boolean {
  if (!word) return false
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
    if (!isWordCharacter(text[at - 1]) && !isWordCharacter(text[at + word.length])) return true
  }
  return false
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url)
  } catch {
    return null
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The URL parser already lowercases names and rewrites "127.1" or "2130706433" as "127.0.0.1". */
const hostName = (url: URL) => url.hostname.replace(/\.+$/, '')

function isAllowed(url: URL, allowedHost: string | undefined): boolean {
  if (!allowedHost) return false
  const allowed = parseUrl(allowedHost.includes('://') ? allowedHost : `http://${allowedHost}`)
  if (!allowed || hostName(allowed) !== hostName(url)) return false
  // This computer also runs other local services: there, the port has to match too.
  return !isLoopback(hostName(url)) || allowed.port === url.port
}

const isLoopback = (host: string) => /^127\.|^\[::1\]$|^(?:.*\.)?localhost$/.test(host)

function isPublicHost(host: string): boolean {
  if (host.startsWith('[')) {
    // Global addresses only. This leaves out loopback, private, link-local and IPv4 addresses written
    // as IPv6; 2002::/16 embeds an IPv4 address as well.
    const first = parseInt(host.slice(1), 16)
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002
  }

  const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)
  if (!ipv4) return host.includes('.') && !/\.(?:localhost|local|lan|internal|home\.arpa)$/.test(host)
  const a = Number(ipv4[1])
  const b = Number(ipv4[2])
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
  )
}
