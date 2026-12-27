// Web mode. Same shapes in the JSON exchanged with the local server.
import type { MediaKey } from './media'

export interface VlcCheck { installed: boolean; version: string | null }
export interface VlcQueueItem { key: MediaKey; url: string; title: string }
export interface VlcPlayRequest {
  /** Id of the account, which means nothing to the server. */
  scope: string
  kind: 'live' | 'vod'
  /** 1 to 200 items: the first one starts, the others follow. */
  queue: VlcQueueItem[]
  /** Seconds, for the first item only. */
  startAt: number
  options: { hardwareDecoding: boolean; networkCachingMs: number }
}
export interface VlcPosition { key: MediaKey; position: number; duration: number; updatedAt: number }
export interface VlcSession {
  id: string
  scope: string
  kind: 'live' | 'vod'
  phase: 'opening' | 'playing' | 'paused' | 'ended' | 'closed' | 'failed'
  /** False when VLC plays but its position cannot be read. */
  tracked: boolean
  currentKey: MediaKey
  position: number
  duration: number
  hasNext: boolean
  /** Last known position of each item played during this session. */
  positions: VlcPosition[]
  updatedAt: number
}
export interface VlcPlayResponse { session: VlcSession; previous: VlcSession | null }
export type VlcCommand =
  | { type: 'toggle' } | { type: 'stop' } | { type: 'next' } | { type: 'seek'; position: number }
