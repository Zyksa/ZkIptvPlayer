import type { PlayerSource, ResolvedStream, StreamMode } from './types'

export interface Method {
  mode: StreamMode
  url: string
  /** An address we guessed: its 404 says nothing about the content. */
  guessed?: boolean
}

export interface MethodContext {
  ffmpeg: boolean
  /** What answered is not a video FFmpeg can read. It may be a playlist without an `.m3u8` address. */
  unsupported: boolean
  /** Also what is only worth trying when the user asks for it. */
  exhaustive?: boolean
}

/** "/live/user/password/12.ts" or "/user/password/12", wherever the server is installed. */
const XTREAM_PATH = /^((?:.*\/)?(?:live|movie|series)\/[^/]+\/[^/]+\/\d+|\/[^/]+\/[^/]+\/\d+)(\.[a-z0-9]+)?$/i

function parse(url: string): URL | null {
  return URL.canParse(url) ? new URL(url) : null
}

function xtreamPlaylist(url: string): string | null {
  const address = parse(url)
  const match = address && XTREAM_PATH.exec(address.pathname)
  if (!match) return null
  address.pathname = `${match[1]}.m3u8`
  return address.href
}

const hasExtension = (url: string) => /\.[a-z0-9]{1,5}$/i.test(parse(url)?.pathname ?? '')

export const isAac = (codec: string | undefined) => /^(?:aac|mp4a)/i.test(codec ?? '')
const isH264 = (codec: string | undefined) => /^(?:h\.?264|avc)/i.test(codec ?? '')

/**
 * Every way of opening a stream, best first. The list is finite and holds no duplicate:
 * trying each entry once always comes to an end.
 */
export function listMethods(
  kind: PlayerSource['kind'],
  { url, videoCodec, audioCodec }: ResolvedStream,
  { ffmpeg, unsupported, exhaustive }: MethodContext,
): Method[] {
  if (url.toLowerCase().includes('.m3u8')) return [{ mode: 'hls', url }]

  const isLive = kind === 'live'
  const isPlainMp4 = !isLive && /\.(?:mp4|m4v)$/i.test(parse(url)?.pathname ?? '') && isH264(videoCodec) && isAac(audioCodec)
  const modes: StreamMode[] = []
  if (!ffmpeg || isPlainMp4) modes.push('direct')
  if (ffmpeg) modes.push(...(isLive ? ['remux'] as const : ['remux', 'h264'] as const))
  const methods: Method[] = modes.map((mode) => ({ mode, url }))

  const guessed = xtreamPlaylist(url)
  if ((unsupported || exhaustive) && (!guessed || !hasExtension(url))) methods.push({ mode: 'hls', url })
  if (guessed) methods.push({ mode: 'hls', url: guessed, guessed: true })
  // Re-encoding a channel costs a lot of processor time, but shows the ones in HEVC or MPEG-2.
  if (exhaustive && isLive && ffmpeg) methods.push({ mode: 'h264', url })
  return methods
}

export const methodKey = ({ mode, url }: Method) => `${mode} ${url}`
