import { onMounted, onScopeDispose, watch } from 'vue'
import { usePlaybackStore } from '@/stores/playback'

const VISIBLE_MS = 3_000
const HIDDEN_MS = 15_000
/** While VLC opens, buttons are disabled: the answer is awaited. */
const OPENING_MS = 1_000

/**
 * Follows what VLC plays. The local server keeps every position, so a tab that slept behind
 * VLC catches up on its return. To be called once, by the root component. No effect on desktop.
 */
export function useVlcSync(): void {
  const playback = usePlaybackStore()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let running = 0

  function schedule() {
    clearTimeout(timer)
    if (stopped) return
    const delay = document.visibilityState === 'hidden' ? HIDDEN_MS : playback.openingKey ? OPENING_MS : VISIBLE_MS
    timer = setTimeout(sync, delay)
  }

  async function sync() {
    clearTimeout(timer)
    const run = ++running
    await playback.syncVlc()
    // Several triggers may overlap: only the last one plans the next reading.
    if (run === running) schedule()
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') schedule()
    else void sync()
  }

  watch(() => playback.openingKey, schedule)
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', sync)
    void sync()
  })
  onScopeDispose(() => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', sync)
  })
}
