import { AppError, type DesktopBridge, type FetchOptions, type FfmpegStatus, type Platform } from '@/contracts'
import type { DesktopStream, DesktopStreamStatus } from '@/contracts'
import { run } from './commands'
import { desktopWindow } from './window'

const bridge: DesktopBridge = {
  openStream: (request) => run<DesktopStream>('open_stream', { request }),
  streamStatus: (sessionId) => run<DesktopStreamStatus>('stream_status', { sessionId }),
  closeStream: (sessionId) => run('close_stream', { sessionId }),
  openInVlc: (url, startAt) => run('open_in_vlc', { url, startAt }),
  ffmpegStatus: () => run<FfmpegStatus>('get_ffmpeg_status'),
  ensureFfmpeg: () => run('ensure_ffmpeg'),
  window: desktopWindow,
}

/** Rust cannot stop a download: cancelling only stops waiting for it. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work
  return new Promise((resolve, reject) => {
    const cancel = () => reject(new AppError('cancelled'))
    if (signal.aborted) cancel()
    signal.addEventListener('abort', cancel, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel))
  })
}

async function fetchBytes(url: string, { signal, onProgress }: FetchOptions = {}): Promise<ArrayBuffer> {
  if (signal?.aborted) throw new AppError('cancelled')
  const answer = await untilAborted(run<ArrayBuffer | number[]>('fetch_provider', { url }), signal)
  // Tauri falls back to a plain array when its binary channel is blocked.
  const bytes = answer instanceof ArrayBuffer ? answer : new Uint8Array(answer).buffer
  onProgress?.(bytes.byteLength)
  return bytes
}

export function createDesktopPlatform(): Platform {
  return {
    mode: 'desktop',
    capabilities: { inAppPlayer: true, vlcRemote: false, windowControls: true, ffmpeg: true, selfUpdate: true },
    fetchBytes,
    openExternal: (url) => run('open_external_url', { url }),
    vlc: null,
    desktop: bridge,
  }
}
