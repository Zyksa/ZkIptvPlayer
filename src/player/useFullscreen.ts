import { readonly, ref, type Ref } from 'vue'
import { getPlatform } from '@/platform'

const isFullscreen = ref(false)
let isListening = false

/** What the window really does wins over what was asked for. */
async function refresh(): Promise<void> {
  const { desktop } = getPlatform()
  isFullscreen.value = desktop
    ? await desktop.window.isFullscreen().catch(() => isFullscreen.value)
    : document.fullscreenElement !== null
}

function listen() {
  if (isListening) return
  isListening = true
  const { desktop } = getPlatform()
  // Never removed: the title bar and the player share this state as long as the page lives.
  if (desktop) desktop.window.onResized(() => void refresh()).catch(() => { isListening = false })
  else document.addEventListener('fullscreenchange', () => void refresh())
  void refresh()
}

async function set(value: boolean): Promise<void> {
  const { desktop } = getPlatform()
  try {
    if (desktop) await desktop.window.setFullscreen(value)
    else if (value) await document.documentElement.requestFullscreen()
    else if (document.fullscreenElement) await document.exitFullscreen()
  } catch {
    // Refused: the state read below tells the truth.
  }
  await refresh()
}

export interface Fullscreen {
  isFullscreen: Readonly<Ref<boolean>>
  set(value: boolean): Promise<void>
  toggle(): Promise<void>
}

/** The only fullscreen state of the application, in the desktop window as in a browser. */
export function useFullscreen(): Fullscreen {
  listen()
  return { isFullscreen: readonly(isFullscreen), set, toggle: () => set(!isFullscreen.value) }
}
