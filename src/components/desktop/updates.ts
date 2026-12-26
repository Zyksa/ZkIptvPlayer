// The update window and its banner. The steps themselves are in `getUpdater()`.
import { readonly, ref, watch } from 'vue'
import { getUpdater, type AppUpdater, type UpdateState } from '@/platform'
import { usePlaybackStore } from '@/stores/playback'

const isOpen = ref(false)
export const isUpdateOpen = isOpen
/** Phase whose message was put aside. The next phase speaks again. */
const dismissed = ref<UpdateState['phase'] | null>(null)
export const dismissedPhase = readonly(dismissed)

export function openUpdate(): void {
  isOpen.value = true
}

export function dismissUpdate(): void {
  dismissed.value = getUpdater()?.state.value.phase ?? null
}

let isAutomatic = false

/** At startup: a failure stays silent, an update only shows a banner. */
export async function checkQuietly(updater: AppUpdater): Promise<void> {
  if (updater.state.value.phase !== 'idle') return
  isAutomatic = true
  await updater.check()
  isAutomatic = false
}

/** Opens the window when the user asked for the check, from the settings. */
export function followUpdates(updater: AppUpdater): void {
  watch(updater.state, ({ phase }, { phase: previous }) => {
    if (phase === 'checking') dismissed.value = null
    if (previous === 'checking' && phase === 'available' && !isAutomatic) isOpen.value = true
  }, { flush: 'sync' })
}

/** Closes the application on Windows. Elsewhere, starts it again unless the window was closed meanwhile. */
export async function installUpdate(updater: AppUpdater): Promise<void> {
  await savePlayback()
  await updater.install()
  if (updater.state.value.phase === 'installed' && isOpen.value) await updater.restart()
}

export async function restartUpdated(updater: AppUpdater): Promise<void> {
  await savePlayback()
  await updater.restart()
}

/** Nothing warns the player before the application stops: stopping saves its position. */
const savePlayback = () => usePlaybackStore().stop()

/** Runs again the step that failed. */
export function retryUpdate(updater: AppUpdater): Promise<void> {
  const state = updater.state.value
  if (state.phase !== 'failed') return Promise.resolve()
  if (state.step === 'install') return installUpdate(updater)
  return state.step === 'restart' ? restartUpdated(updater) : updater[state.step]()
}
