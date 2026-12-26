import { computed, onMounted, shallowRef } from 'vue'
import { isNewerVersion } from '@/components/shell/version'
import { getPlatform, getUpdater } from '@/platform'
import { usePreferencesStore } from '@/stores/preferences'

export interface UpdateCheck {
  text: string
  /** Page of the new version, in web mode. The desktop application installs it by itself. */
  url?: string
  isChecking?: boolean
  /** An installation has started: there is nothing left to check. */
  isInstalling?: boolean
}

const NOT_CHECKED: UpdateCheck = { text: 'Pas encore vérifié depuis que ZkPlayer est ouvert.' }
const FAILED: UpdateCheck = { text: 'La vérification a échoué. Réessayez dans quelques minutes.' }
const CHECKING: UpdateCheck = { text: 'Vérification…', isChecking: true }
const UP_TO_DATE: UpdateCheck = { text: 'Vous avez la dernière version.' }
const available = (version: string) => `La version ${version} est disponible.`

export function useUpdateCheck() {
  const updater = getUpdater()
  return updater ? desktopCheck(updater) : webCheck()
}

function webCheck() {
  const preferences = usePreferencesStore()
  const version = shallowRef(__APP_VERSION__)
  const result = shallowRef(NOT_CHECKED)

  async function check() {
    result.value = CHECKING
    const info = await getPlatform().vlc?.serverInfo().catch(() => null)
    if (info) version.value = info.version
    if (!info?.latestVersion) result.value = FAILED
    else if (!isNewerVersion(info.latestVersion, info.version)) result.value = UP_TO_DATE
    else result.value = { text: available(info.latestVersion), url: info.releaseUrl ?? undefined }
  }
  // The local server keeps the answer for a day: this is not one more request to the outside.
  onMounted(() => { if (preferences.values.checkUpdates) void check() })

  return { version, result, check }
}

function desktopCheck(updater: NonNullable<ReturnType<typeof getUpdater>>) {
  const result = computed<UpdateCheck>(() => {
    const state = updater.state.value
    switch (state.phase) {
      case 'idle': return NOT_CHECKED
      case 'checking': return CHECKING
      case 'up_to_date': return UP_TO_DATE
      case 'available': return { text: available(state.update.version) }
      case 'downloading': return { text: `Téléchargement de la version ${state.update.version}…`, isInstalling: true }
      case 'downloaded': return { text: `La version ${state.update.version} est prête à être installée.`, isInstalling: true }
      case 'installing': return { text: `Installation de la version ${state.update.version}…`, isInstalling: true }
      case 'installed': return { text: `La version ${state.update.version} est installée. Redémarrez ZkPlayer pour l'utiliser.`, isInstalling: true }
      default: return state.step === 'check' ? FAILED : { text: "La mise à jour n'a pas abouti." }
    }
  })
  return { version: shallowRef(__APP_VERSION__), result, check: () => updater.check() }
}
