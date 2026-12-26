import { onScopeDispose, watch } from 'vue'
import type { HistoryStore, SavedMedia } from '@/contracts'
import type { PlayerState } from './types'

const SAVE_EVERY_MS = 10_000

export interface PlayerProgress {
  /** Saves the previous content, then follows this one. Call it before the engine opens or closes anything. */
  follow(media: SavedMedia | null): void
  save(): void
}

export interface ProgressOptions {
  state: Readonly<PlayerState>
  history: Pick<HistoryStore, 'recordStart' | 'recordProgress'>
  /** Closing the window of the application. */
  onCloseRequested?: (handler: () => void) => Promise<() => void>
}

/** Writes the position in the history: every 10 seconds, at each pause, and whenever the content goes away. */
export function usePlayerProgress({ state, history, onCloseRequested }: ProgressOptions): PlayerProgress {
  let media: SavedMedia | null = null
  let savedAt = 0
  let savedPosition = -1

  function save() {
    // Before the first image, the position was asked for, not reached.
    if (!media || !state.started || state.kind === 'live' || state.position === savedPosition) return
    savedAt = Date.now()
    savedPosition = state.position
    // Without a known length, the end is wherever the film ended.
    const duration = state.duration ?? (state.phase === 'ended' ? state.position : 0)
    history.recordProgress(media, state.position, duration)
  }

  function follow(next: SavedMedia | null) {
    save()
    media = next
    savedPosition = -1
  }

  watch(() => state.started, (started) => {
    if (!started || !media) return
    history.recordStart(media)
    savedAt = Date.now()
  }, { flush: 'sync' })
  watch(() => state.phase, (phase) => {
    if (phase === 'paused' || phase === 'ended' || phase === 'failed') save()
  })
  watch(() => state.position, () => {
    if (Date.now() - savedAt >= SAVE_EVERY_MS) save()
  })

  let stopped = false
  let unlisten: (() => void) | undefined
  void onCloseRequested?.(save).then((stop) => {
    if (stopped) stop()
    else unlisten = stop
  }).catch(() => {})
  window.addEventListener('pagehide', save)

  onScopeDispose(() => {
    follow(null)
    stopped = true
    unlisten?.()
    window.removeEventListener('pagehide', save)
  })

  return { follow, save }
}
