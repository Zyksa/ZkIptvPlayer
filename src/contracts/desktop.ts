// Commandes Rust ; noms de champs en camelCase dans les deux sens
export interface DesktopStreamRequest {
  url: string
  kind: 'live' | 'vod'
  mode: 'direct' | 'remux' | 'h264' | 'hls'
  startAt: number
  audioTrack: number | null
  /** true si le fournisseur annonce déjà de l'AAC. */
  copyAudio: boolean
  bufferMb: number
  hardwareDecoding: boolean
}
export interface DesktopStream { sessionId: string; playUrl: string }
export interface DesktopStreamStatus {
  phase: 'opening' | 'streaming' | 'ended' | 'failed'
  durationSec: number | null
  /** Position réelle de la première image envoyée. */
  startOffsetSec: number | null
  audioTracks: { index: number; language?: string; title?: string; codec?: string }[]
  error: { code: 'http' | 'timeout' | 'network' | 'unsupported' | 'ffmpeg_missing'; status?: number } | null
}
export interface FfmpegStatus {
  available: boolean
  version: string | null
  phase: 'idle' | 'preparing' | 'downloading' | 'verifying' | 'extracting' | 'installing' | 'done' | 'error'
  downloadedBytes: number
  totalBytes: number
  error: string | null
}
