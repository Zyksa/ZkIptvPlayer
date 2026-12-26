import type { AccountDraft } from '@/contracts'

export type XtreamDraft = Extract<AccountDraft, { kind: 'xtream' }>

/** What a user pastes: a provider link, a playlist address, or a whole message. Null when nothing usable is found. */
export function parseConnectionInput(input: string): AccountDraft | null {
  const text = cleanPaste(input)
  if (!text) return null

  const isSingleWord = !/\s/.test(text)
  const urls = isSingleWord
    ? [text]
    : (text.match(/https?:\/\/[^\s<>"«»]+/gi) ?? []).map((url) => url.replace(/[),.;!?*\]]+$/, ''))

  for (const url of urls) {
    const draft = parseXtreamLink(url)
    if (draft) return draft
  }
  const draft = readLabels(text, urls) ?? readThreeWords(text)
  if (draft) return draft

  const url = urls.find((candidate) => PLAYLIST_FILE.test(candidate)) ?? urls[0]
  const playlist = url ? parsePlaylistUrl(url) : null
  return playlist ? { kind: 'm3u', url: playlist } : null
}

/** Reads http://server/get.php?username=…&password=… and the same link to player_api.php or xmltv.php. */
export function parseXtreamLink(link: string): XtreamDraft | null {
  const text = cleanPaste(link)
  const url = webAddress(text)
  const endpoint = url && XTREAM_ENDPOINT.exec(url.pathname)
  if (!endpoint) return null
  const username = parameter(url, 'username')
  const password = parameter(url, 'password')
  const server = parseServerAddress(text.split('?')[0])
  return server && username && password ? { kind: 'xtream', server, username, password } : null
}

/**
 * Server address without a trailing slash. A missing scheme stays missing: the caller has to try both.
 * Null when it is not a web address, or when it contains a user name.
 */
export function parseServerAddress(input: string): string | null {
  const text = cleanPaste(input)
  const url = webAddress(text)
  if (!url) return null
  const address = (url.origin + url.pathname.replace(XTREAM_ENDPOINT, '')).replace(/\/+$/, '')
  return hasScheme(text) ? address : address.replace(/^http:\/\//, '')
}

/** Address of a playlist file, with http:// added when needed. A bare server is not a playlist. */
export function parsePlaylistUrl(input: string): string | null {
  const url = webAddress(cleanPaste(input), true)
  if (!url || (url.pathname === '/' && !url.search)) return null
  // Without its two parameters, a provider link leads nowhere.
  if (XTREAM_ENDPOINT.test(url.pathname) && !(parameter(url, 'username') && parameter(url, 'password'))) return null
  return url.href
}

const XTREAM_ENDPOINT = /\/+(?:get|player_api|xmltv)\.php$/i

const PLAYLIST_FILE = /\.m3u8?(?:[?#]|$)/i

const hasScheme = (text: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(text)

/** Removes the invisible characters that messaging apps add, and undoes the escaping of HTML mails. */
function cleanPaste(input: string): string {
  return input.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').replace(/&amp;/gi, '&').trim()
}

function webAddress(text: string, allowUser = false): URL | null {
  if (!text || /\s/.test(text)) return null
  let url: URL
  try {
    url = new URL(hasScheme(text) ? text : `http://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (!allowUser && (url.username || url.password)) return null
  // "bonjour" is a valid host for the URL parser, not an address someone was given.
  return hasScheme(text) || /[.:]/.test(text) ? url : null
}

function parameter(url: URL, name: string): string {
  for (const [key, value] of url.searchParams) if (key.toLowerCase() === name) return value.trim()
  return ''
}

const LABELS = {
  server: String.raw`serveur|server|portail|portal|h[oôó]te|host|dns|adresse|url|lien|link`,
  port: 'port',
  username: String.raw`nom\s+d['’]utilisateur|utilisateur|user\s*name|user|identifiant|login|id`,
  password: String.raw`mot\s+de\s+passe|mdp|pass\s*word|pass|pwd`,
}

/** "Label : value", with the value possibly on the next line, and any decoration in between. */
const labelled = (names: string) => new RegExp(
  String.raw`(?<![\p{L}\p{N}_])(?:${names})(?:[*_\x60 \t]*(?:[:=|➜→➤►»]|[-–]+>?(?=\s))[*_\x60]*\s*|[*_\x60 \t]*\n\s*)(\S+)`,
  'giu',
)

const PATTERNS = {
  server: labelled(LABELS.server),
  port: labelled(LABELS.port),
  username: labelled(LABELS.username),
  password: labelled(LABELS.password),
}
const STARTS_WITH_LABEL = new RegExp(`^(?:${Object.values(LABELS).join('|')})(?![\\p{L}\\p{N}_])`, 'iu')

function readLabels(text: string, urls: readonly string[]): XtreamDraft | null {
  const username = valuesOf(text, 'username')[0]
  const password = valuesOf(text, 'password')[0]
  if (!username || !password) return null

  const candidates = [...valuesOf(text, 'server'), ...urls].filter((address) => !PLAYLIST_FILE.test(address))
  for (const candidate of candidates) {
    let server = parseServerAddress(candidate)
    if (!server) continue
    const port = valuesOf(text, 'port')[0]
    if (port && /^\d{1,5}$/.test(port) && !/:\d+(?:\/|$)/.test(server)) {
      server = parseServerAddress(server.replace(/^((?:https?:\/\/)?[^/]+)/, `$1:${port}`)) ?? server
    }
    return { kind: 'xtream', server, username, password }
  }
  return null
}

function valuesOf(text: string, name: keyof typeof LABELS): string[] {
  const values: string[] = []
  for (const match of text.matchAll(PATTERNS[name])) {
    const [whole, raw] = match
    const rest = text.slice(match.index + whole.length - raw.length)
    // A label right under another label is the next line of a list, not a value.
    if (whole.slice(0, -raw.length).includes('\n') && STARTS_WITH_LABEL.test(rest)) continue
    const value = raw.replace(/^[*_`"'«<]+|[*_`"'»>]+$|[,;]+$/g, '')
    if (value) values.push(value)
  }
  return values
}

/** Server, username and password one after the other, without labels. */
function readThreeWords(text: string): XtreamDraft | null {
  const words = text.split(/\s+/)
  if (words.length !== 3) return null
  const server = parseServerAddress(words[0])
  return server ? { kind: 'xtream', server, username: words[1], password: words[2] } : null
}
