import { shallowReadonly, shallowRef, type ShallowRef } from 'vue'
import type { Update } from '@tauri-apps/plugin-updater'

export interface UpdateInfo { version: string; notes: string }

export type UpdateState =
  | { phase: 'idle' | 'checking' | 'up_to_date' }
  | { phase: 'available' | 'downloaded' | 'installing' | 'installed'; update: UpdateInfo }
  /** `totalBytes` is null when the server does not announce a size. */
  | { phase: 'downloading'; update: UpdateInfo; receivedBytes: number; totalBytes: number | null }
  /** `step` tells what to try again. */
  | { phase: 'failed'; step: 'check' | 'download' | 'install' | 'restart'; update: UpdateInfo | null }

/** No method ever rejects: failures are in `state`. A call that makes no sense in the current state does nothing. */
export interface AppUpdater {
  readonly state: Readonly<ShallowRef<UpdateState>>
  check(): Promise<void>
  download(): Promise<void>
  /** After `downloaded`. On Windows, the application closes and the installer starts it again. */
  install(): Promise<void>
  /** After `installed`, on the systems where the application is still open. */
  restart(): Promise<void>
}

export function createAppUpdater(): AppUpdater {
  const state = shallowRef<UpdateState>({ phase: 'idle' })
  // The same object from the check to the installation: a second check could find another version, or nothing.
  let found: { update: Update; info: UpdateInfo } | null = null

  const canRun = (step: 'check' | 'download' | 'install' | 'restart', phases: UpdateState['phase'][]) =>
    phases.includes(state.value.phase) || (state.value.phase === 'failed' && state.value.step === step)

  function fail(step: 'check' | 'download' | 'install' | 'restart', error: unknown) {
    console.error(`[update] ${step} failed:`, error)
    state.value = { phase: 'failed', step, update: found?.info ?? null }
  }

  return {
    state: shallowReadonly(state),
    async check() {
      if (!canRun('check', ['idle', 'up_to_date', 'available', 'failed'])) return
      state.value = { phase: 'checking' }
      try {
        const { check } = await import('@tauri-apps/plugin-updater')
        const update = await check()
        found?.update.close().catch(() => undefined)
        found = update && { update, info: { version: update.version, notes: update.body ?? '' } }
        state.value = found ? { phase: 'available', update: found.info } : { phase: 'up_to_date' }
      } catch (error) {
        fail('check', error)
      }
    },
    async download() {
      if (!found || !canRun('download', ['available'])) return
      const { update, info } = found
      let receivedBytes = 0
      let totalBytes: number | null = null
      const publish = () => { state.value = { phase: 'downloading', update: info, receivedBytes, totalBytes } }
      publish()
      try {
        await update.download((event) => {
          if (event.event === 'Started') totalBytes = event.data.contentLength ?? null
          else if (event.event === 'Progress') receivedBytes += event.data.chunkLength
          publish()
        })
        // Not on the "Finished" event: the signature is checked after it.
        state.value = { phase: 'downloaded', update: info }
      } catch (error) {
        fail('download', error)
      }
    },
    async install() {
      if (!found || !canRun('install', ['downloaded'])) return
      state.value = { phase: 'installing', update: found.info }
      try {
        await found.update.install()
        state.value = { phase: 'installed', update: found.info }
      } catch (error) {
        fail('install', error)
      }
    },
    async restart() {
      if (!found || !canRun('restart', ['installed'])) return
      state.value = { phase: 'installed', update: found.info }
      try {
        await (await import('@tauri-apps/plugin-process')).relaunch()
      } catch (error) {
        fail('restart', error)
      }
    },
  }
}
