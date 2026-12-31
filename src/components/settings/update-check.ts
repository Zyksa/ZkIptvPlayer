import { onMounted, shallowRef } from 'vue'
import { installUpdate } from '@/components/shell/auto-update'
import { isNewerVersion } from '@/components/shell/version'
import { getPlatform } from '@/platform'
import { usePreferencesStore } from '@/stores/preferences'

export interface UpdateCheck {
  text: string
  /** Page of the new version. */
  url?: string
  /** Only when this copy can update itself. */
  install?: () => void
  isChecking?: boolean
}

const NOT_CHECKED: UpdateCheck = { text: 'Pas encore vérifié depuis que ZkPlayer est ouvert.' }
const FAILED: UpdateCheck = { text: 'La vérification a échoué. Réessayez dans quelques minutes.' }
const CHECKING: UpdateCheck = { text: 'Vérification…', isChecking: true }
const UP_TO_DATE: UpdateCheck = { text: 'Vous avez la dernière version.' }

export function useUpdateCheck() {
  const preferences = usePreferencesStore()
  const version = shallowRef(__APP_VERSION__)
  const result = shallowRef(NOT_CHECKED)

  async function check() {
    result.value = CHECKING
    const info = await getPlatform().vlc.serverInfo().catch(() => null)
    if (info) version.value = info.version
    if (!info?.latestVersion) result.value = FAILED
    else if (!isNewerVersion(info.latestVersion, info.version)) result.value = UP_TO_DATE
    else {
      result.value = {
        text: `La version ${info.latestVersion} est disponible.`,
        url: info.releaseUrl ?? undefined,
        install: info.canUpdate ? () => { void installUpdate(info) } : undefined,
      }
    }
  }
  // The local server keeps the answer for a day: this is not one more request to the outside.
  onMounted(() => { if (preferences.values.checkUpdates) void check() })

  return { version, result, check }
}
