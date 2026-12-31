import { shallowReactive, shallowRef } from 'vue'
import { createTabMemory } from '@/composables/tab-memory'
import { AppError, type ServerInfo } from '@/contracts'
import { getPlatform } from '@/platform'
import { isActive } from '@/stores/playback'
import { useToast } from '@/ui'
import { isNewerVersion } from './version'

const POLL_MS = 500
/** The local server is replaced in a few seconds. Beyond that, the usual message about its absence takes over. */
const RESTART_LIMIT_MS = 60_000

export interface CurrentUpdate {
  version: string
  /** Of the download, from 0 to 1. */
  progress: number | null
  canPostpone: boolean
}

/** The update under way: it takes the whole page, which then loads again. */
export const currentUpdate = shallowRef<CurrentUpdate | null>(null)

/** One attempt per tab: neither a failure nor "Plus tard" may start again at each reload. */
const attempts = createTabMemory<true>('updates', 5)

const isPlaying = async () => {
  const session = await getPlatform().vlc.status()
  return session !== null && isActive(session)
}

/** When the application opens. Never throws. */
export async function autoUpdate(info: ServerInfo): Promise<void> {
  const { version, latestVersion, canUpdate } = info
  if (!canUpdate || !latestVersion || !isNewerVersion(latestVersion, version) || attempts.get(latestVersion)) return
  // The page was reloaded during a film: replacing the server would lose its position.
  if (await isPlaying().catch(() => true)) return
  attempts.set(latestVersion, true)
  await installUpdate(info)
}

/** Loads the page again once the new version answers. Never throws. */
export async function installUpdate({ version, latestVersion }: ServerInfo): Promise<void> {
  if (currentUpdate.value || !latestVersion) return
  const toast = useToast()
  const { vlc } = getPlatform()
  const update = shallowReactive<CurrentUpdate>({ version: latestVersion, progress: 0, canPostpone: true })
  try {
    if (await isPlaying()) {
      toast.show({ message: 'Arrêtez d\'abord la vidéo en cours, puis mettez ZkPlayer à jour.' })
      return
    }
    currentUpdate.value = update
    await vlc.startUpdate()
    let lostAt: number | null = null
    while (currentUpdate.value === update) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      const status = await vlc.updateStatus().catch((error: unknown) => {
        if (error instanceof AppError && error.code === 'server_stopped') return null
        throw error
      })
      if (currentUpdate.value !== update) return
      if (!status) {
        update.canPostpone = false
        lostAt ??= Date.now()
        if (Date.now() - lostAt > RESTART_LIMIT_MS) break
      } else if (status.version !== version) {
        window.location.reload()
        return
      } else if (status.phase === 'downloading' || status.phase === 'installing') {
        update.progress = status.progress
        update.canPostpone = status.phase === 'downloading'
      } else if (status.phase === 'idle' && update.canPostpone) {
        // Postponed in another tab.
        break
      } else {
        // Either said so, or the previous version is back.
        throw new Error('update failed')
      }
    }
  } catch {
    toast.show({ message: 'La mise à jour a échoué. ZkPlayer réessaiera à sa prochaine ouverture.', tone: 'error' })
  }
  if (currentUpdate.value === update) currentUpdate.value = null
}

export async function postponeUpdate(): Promise<void> {
  const status = await getPlatform().vlc.cancelUpdate().catch(() => null)
  // Too late: the files are being replaced.
  if (status?.phase !== 'installing') currentUpdate.value = null
}
