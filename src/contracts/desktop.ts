// Rust commands. Field names are in camelCase both ways.
export interface DesktopStreamRequest {
  url: string
  kind: 'live' | 'vod'
  mode: 'direct' | 'remux' | 'h264' | 'hls'
  startAt: number
  audioTrack: number | null
  /** True when the provider already announces AAC. */
  copyAudio: boolean
  bufferMb: number
  hardwareDecoding: boolean
}
export interface DesktopStream { sessionId: string; playUrl: string }
export interface DesktopStreamStatus {
  phase: 'opening' | 'streaming' | 'ended' | 'failed'
  durationSec: number | null
  /** Real position of the first picture sent. */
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
