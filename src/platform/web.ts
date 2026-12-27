import {
  AppError,
  type FetchOptions, type Platform, type VlcCheck, type VlcPlayResponse, type VlcRemote, type VlcSession,
} from '@/contracts'
import { readError } from './errors'
import { reportServer } from './server-return'

// Without this header, the local server refuses the call.
const API_HEADERS = { 'X-ZkPlayer': '1' }

/**
 * The local server gives up at 200 MB by cutting the connection. A little less may have arrived by then,
 * and no real catalog comes this close to the limit.
 */
const NEAR_SIZE_LIMIT = 190 * 1024 * 1024

/** `origin` is only given by tests: the page and its API share the same address. */
export function createWebPlatform({ origin = '' } = {}): Platform {
  async function call(path: string, init: RequestInit = {}): Promise<Response> {
    try {
      const response = await fetch(origin + path, { cache: 'no-store', ...init, headers: { ...API_HEADERS, ...init.headers } })
      reportServer(true)
      return response
    } catch {
      if (init.signal?.aborted) throw new AppError('cancelled')
      reportServer(false)
      throw new AppError('server_stopped')
    }
  }

  async function failureOf(response: Response): Promise<AppError> {
    const body: unknown = await response.json().catch(() => null)
    return readError((body as { error?: unknown } | null)?.error)
  }

  async function readJson<T>(response: Response): Promise<T> {
    if (!response.ok) throw await failureOf(response)
    try {
      return await response.json() as T
    } catch {
      throw new AppError('unknown', 'unreadable answer from the local server')
    }
  }

  const get = async <T>(path: string) => readJson<T>(await call(path))
  const post = (path: string, body: unknown, signal?: AbortSignal) => call(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

  async function fetchBytes(url: string, { signal, onProgress }: FetchOptions = {}): Promise<ArrayBuffer> {
    const response = await post('/api/fetch', { url }, signal)
    if (!response.ok) throw signal?.aborted ? new AppError('cancelled') : await failureOf(response)

    const chunks: Uint8Array[] = []
    let received = 0
    try {
      const reader = response.body?.getReader()
      for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
        chunks.push(part.value)
        received += part.value.length
        onProgress?.(received)
      }
    } catch {
      if (signal?.aborted) throw new AppError('cancelled')
      // The local server did answer: it is the provider that failed on the way.
      throw new AppError(received > NEAR_SIZE_LIMIT ? 'too_large' : 'unreachable', `connection cut after ${received} bytes`)
    }

    const bytes = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    return bytes.buffer
  }

  const vlc: VlcRemote = {
    check: () => get<VlcCheck>('/api/vlc/check'),
    play: async (request) => readJson<VlcPlayResponse>(await post('/api/vlc', request)),
    status: async () => (await get<{ session: VlcSession | null }>('/api/vlc/status')).session,
    async command(command) {
      const response = await post('/api/vlc/command', command)
      // Nothing is playing any more.
      if (response.status === 409) return null
      return (await readJson<{ session: VlcSession }>(response)).session
    },
    serverInfo: () => get('/api/info'),
    async quitServer() {
      await readJson(await call('/api/quit', { method: 'POST' }))
    },
  }

  return {
    mode: 'web',
    capabilities: { inAppPlayer: false, vlcRemote: true, windowControls: false, ffmpeg: false, selfUpdate: false },
    fetchBytes,
    async openExternal(url) {
      if (!/^https?:\/\//i.test(url)) throw new AppError('invalid_url')
      window.open(url, '_blank', 'noopener,noreferrer')
    },
    vlc,
    desktop: null,
  }
}
