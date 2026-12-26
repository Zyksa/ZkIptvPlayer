import type { AppErrorCode, DesktopStreamRequest, DesktopStreamStatus } from '@/contracts'

export type StreamMode = DesktopStreamRequest['mode']

/** `opening` lasts until the first image of a content. Later waits, reopenings included, are `buffering`. */
export type PlayerPhase = 'idle' | 'opening' | 'playing' | 'paused' | 'buffering' | 'ended' | 'failed'

/** `decode`: the image arrived, and this window cannot show it. */
export type FailureCode = NonNullable<DesktopStreamStatus['error']>['code'] | 'decode' | AppErrorCode
export interface PlayerFailure { code: FailureCode; status?: number }

export interface ResolvedStream {
  /** Holds the password: never logged, never kept in the state. */
  url: string
  videoCodec?: string
  audioCodec?: string
  /** Seconds, as announced by the provider. */
  duration?: number
}

export interface PlayerSource {
  kind: 'live' | 'vod'
  /** Seconds. Ignored for a channel. */
  startAt: number
  /** Called at each opening and at each `retry`. May throw an AppError. */
  resolve(): Promise<ResolvedStream>
}

export interface PlayerTrack { id: number; language?: string; title?: string; codec?: string }

export interface PlayerState {
  phase: PlayerPhase
  kind: PlayerSource['kind']
  /** What the user asked for. Right during `opening` and `buffering` too, unlike `phase`. */
  paused: boolean
  /** The first image of this content was shown. */
  started: boolean
  /** Seconds. During a jump, the position asked for. */
  position: number
  /** Seconds. null: unknown, or a channel. */
  duration: number | null
  /** The progress bar can be used. */
  seekable: boolean
  volume: number
  muted: boolean
  speed: number
  audioTracks: readonly PlayerTrack[]
  /** null: chosen automatically. */
  audioTrack: number | null
  subtitleTracks: readonly PlayerTrack[]
  /** null: no subtitles. */
  subtitleTrack: number | null
  mode: StreamMode | null
  /** FFmpeg is missing: many videos cannot be opened here. */
  limited: boolean
  failure: PlayerFailure | null
  /** Only sound is played: a radio, or a channel whose image this window cannot show. */
  soundOnly: boolean
  /** After a failure or without an image, `tryAnother` still has something to try. */
  canTryAnother: boolean
}
