import { readonly, ref, type Ref } from 'vue'

const isFullscreen = ref(false)
let isListening = false

function refresh() {
  isFullscreen.value = document.fullscreenElement !== null
}

function listen() {
  if (isListening) return
  isListening = true
  // Never removed: the whole application shares this state as long as the page lives.
  document.addEventListener('fullscreenchange', refresh)
  refresh()
}

async function set(value: boolean): Promise<void> {
  try {
    if (value) await document.documentElement.requestFullscreen()
    else if (document.fullscreenElement) await document.exitFullscreen()
  } catch {
    // Refused: the state read below tells the truth.
  }
  refresh()
}

export interface Fullscreen {
  isFullscreen: Readonly<Ref<boolean>>
  set(value: boolean): Promise<void>
  toggle(): Promise<void>
}

/** The only fullscreen state of the application. */
export function useFullscreen(): Fullscreen {
  listen()
  return { isFullscreen: readonly(isFullscreen), set, toggle: () => set(!isFullscreen.value) }
}
