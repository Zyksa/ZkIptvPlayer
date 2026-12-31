import { shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { errorMessage } from '@/domain/messages'
import { getPlatform } from '@/platform'
import type { ServerInfo } from '@/contracts'
import { getStorage, type StorageProblem } from '@/storage'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { useToast } from '@/ui'
import { BANNER_PRIORITY, useBanner } from './banners'
import { formatMoment, useCatalogUpdate } from './catalog-update'
import { autoUpdate, installUpdate } from './auto-update'
import { isServerStopped } from './local-server'
import { isNewerVersion } from './version'
import { VLC_DOWNLOAD_URL, checkVlc, isCheckingVlc, vlcCheck } from './vlc-check'

/** Once, in the root component. */
export function useShellBanners(): void {
  useBanner(BANNER_PRIORITY.serverStopped, () => (isServerStopped.value
    ? { tone: 'error', message: 'ZkPlayer est arrêté. Relancez-le depuis son icône.' }
    : null))
  useVlcBanner()
  useProviderBanner()
  useStorageBanner()
  useUpdateBanner()
}

function useVlcBanner() {
  const playback = usePlaybackStore()
  const toast = useToast()
  watch(() => playback.error?.code, (code) => {
    if (code === 'vlc_not_found') void checkVlc()
  })
  let answer: number | undefined
  async function checkAgain() {
    const found = await checkVlc()
    if (!found) return
    // The one before says the opposite, or the same.
    if (answer !== undefined) toast.dismiss(answer)
    answer = toast.show(found.installed ? { message: 'VLC est prêt' } : { message: 'VLC est toujours introuvable', tone: 'error' })
  }
  useBanner(BANNER_PRIORITY.playerMissing, () => (vlcCheck.value?.installed === false
    ? {
        tone: 'warning',
        // The connection page has its own line about VLC.
        onlyInside: true,
        message: "VLC n'est pas installé. ZkPlayer en a besoin pour lire vos vidéos.",
        actions: [
          { label: 'Télécharger VLC', href: VLC_DOWNLOAD_URL },
          { label: isCheckingVlc.value ? 'Vérification…' : 'Vérifier à nouveau', run: checkAgain, loading: isCheckingVlc.value },
        ],
      }
    : null))
}

function useProviderBanner() {
  const session = useSessionStore()
  const router = useRouter()
  const { isAsked, updatedAt, update } = useCatalogUpdate()
  useBanner(BANNER_PRIORITY.providerSilent, () => {
    const { error, phase } = session
    // In the settings, the error can be about a connection being edited: that form shows it.
    if (!error || phase !== 'ready' || router.currentRoute.value.name === 'settings') return null
    const isSilent = error.code === 'unreachable' || error.code === 'timeout'
    const reason = isSilent ? 'Serveur injoignable.' : errorMessage(error)
    return {
      tone: 'warning',
      onlyInside: true,
      message: updatedAt.value === null ? reason : `${reason} Catalogue du ${formatMoment(updatedAt.value)}.`,
      actions: [{ label: isAsked.value ? 'Nouvel essai…' : 'Réessayer', run: () => { void update() }, loading: isAsked.value }],
    }
  })
}

const STORAGE_MESSAGES: Record<`${StorageProblem['target']}_${StorageProblem['reason']}`, string> = {
  data_full: 'Espace de stockage plein, vos derniers changements ne sont pas enregistrés.',
  data_blocked: "Votre navigateur bloque l'enregistrement, vos derniers changements ne sont pas enregistrés.",
  catalog_full: 'Espace de stockage plein, votre catalogue sera téléchargé à chaque ouverture.',
  catalog_blocked: "Votre navigateur bloque l'enregistrement, votre catalogue sera téléchargé à chaque ouverture.",
}

function useStorageBanner() {
  const problem = shallowRef<StorageProblem | null>(null)
  const dismissed = new Set<string>()
  const keyOf = ({ target, reason }: StorageProblem) => `${target}_${reason}` as const
  getStorage().onStorageProblem((next) => {
    // Playback saves every few seconds: once read, the same message must not come back.
    if (dismissed.has(keyOf(next))) return
    // Lost changes matter more than a catalog to download again.
    if (next.target === 'data' || problem.value === null) problem.value = next
  })
  useBanner(BANNER_PRIORITY.storageFull, () => {
    const current = problem.value
    return current && {
      tone: 'error',
      message: STORAGE_MESSAGES[keyOf(current)],
      onDismiss: () => {
        dismissed.add(keyOf(current))
        problem.value = null
      },
    }
  })
}

function useUpdateBanner() {
  const preferences = usePreferencesStore()
  const release = shallowRef<ServerInfo & { latestVersion: string; releaseUrl: string } | null>(null)
  watch(() => preferences.values.checkUpdates, async (isWanted, before) => {
    release.value = null
    if (!isWanted) return
    const info = await getPlatform().vlc.serverInfo().catch(() => null)
    if (!info?.latestVersion || !info.releaseUrl || !isNewerVersion(info.latestVersion, info.version)) return
    release.value = { ...info, latestVersion: info.latestVersion, releaseUrl: info.releaseUrl }
    // When the application opens, not when the setting is switched on.
    if (before === undefined) void autoUpdate(info)
  }, { immediate: true })
  useBanner(BANNER_PRIORITY.update, () => {
    const info = release.value
    return info && {
      tone: 'info',
      message: `ZkPlayer ${info.latestVersion} est disponible.`,
      actions: [info.canUpdate
        ? { label: 'Mettre à jour', run: () => { void installUpdate(info) } }
        : { label: 'Voir la nouvelle version', href: info.releaseUrl }],
      onDismiss: () => { release.value = null },
    }
  })
}
