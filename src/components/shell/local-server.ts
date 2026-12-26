import { onScopeDispose, readonly, ref } from 'vue'
import { AppError } from '@/contracts'
import { getPlatform } from '@/platform'

const CHECK_MS = 5_000
/** Once it is gone, or may be: the answer is awaited. */
const DOUBT_MS = 1_500

const stopped = ref(false)
const quit = ref(false)

/** Web mode: the small server behind the page does not answer any more. */
export const isServerStopped = readonly(stopped)
/** The user chose "Quitter ZkPlayer". */
export const hasQuit = readonly(quit)

export async function quitServer(): Promise<void> {
  await getPlatform().vlc?.quitServer()
  quit.value = true
}

/** Once, in the root component. `onReturn` runs when the server answers again. */
export function trackLocalServer(onReturn: () => void): void {
  const remote = getPlatform().vlc
  if (!remote) return
  let failures = 0
  let isOver = false
  let timer: ReturnType<typeof setTimeout> | undefined

  async function check() {
    clearTimeout(timer)
    if (isOver || quit.value) return
    try {
      await remote!.status()
      failures = 0
      if (stopped.value) {
        stopped.value = false
        onReturn()
      }
    } catch (error) {
      // Any other answer still is an answer. One missed call can be a computer waking up.
      failures = error instanceof AppError && error.code === 'server_stopped' ? failures + 1 : 0
      if (failures > 1) stopped.value = true
    }
    if (!isOver) timer = setTimeout(check, failures > 0 ? DOUBT_MS : CHECK_MS)
  }
  function onVisibilityChange() {
    if (document.visibilityState === 'visible') void check()
    else clearTimeout(timer)
  }

  timer = setTimeout(check, CHECK_MS)
  document.addEventListener('visibilitychange', onVisibilityChange)
  onScopeDispose(() => {
    isOver = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  })
}
