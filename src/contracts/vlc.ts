// Mode web ; mêmes formes en JSON sur le réseau local
import type { MediaKey } from './media'

export interface VlcCheck { installed: boolean; version: string | null }
export interface VlcQueueItem { key: MediaKey; url: string; title: string }
export interface VlcPlayRequest {
  /** Identifiant du compte ; opaque pour le serveur. */
  scope: string
  kind: 'live' | 'vod'
  /** 1 à 200 éléments ; le premier est lancé, les suivants s'enchaînent. */
  queue: VlcQueueItem[]
  /** Secondes, appliqué au premier élément seulement. */
  startAt: number
  options: { hardwareDecoding: boolean; networkCachingMs: number }
}
export interface VlcPosition { key: MediaKey; position: number; duration: number; updatedAt: number }
export interface VlcSession {
  id: string
  scope: string
  kind: 'live' | 'vod'
  phase: 'opening' | 'playing' | 'paused' | 'ended' | 'closed' | 'failed'
  /** false : VLC joue mais sa position est illisible. */
  tracked: boolean
  currentKey: MediaKey
  position: number
  duration: number
  hasNext: boolean
  /** Dernière position connue de chaque élément lu pendant cette session. */
  positions: VlcPosition[]
  updatedAt: number
}
export interface VlcPlayResponse { session: VlcSession; previous: VlcSession | null }
export type VlcCommand =
  | { type: 'toggle' } | { type: 'stop' } | { type: 'next' } | { type: 'seek'; position: number }
