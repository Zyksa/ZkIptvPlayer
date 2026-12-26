<template>
  <SettingsSection id="diagnostic" title="Diagnostic">
    <p class="setting-help">À copier quand vous demandez de l'aide. Il ne contient ni identifiant, ni mot de passe, ni adresse de serveur.</p>
    <dl class="settings-facts">
      <template v-for="{ label, value } in rows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></template>
    </dl>
    <div class="settings-buttons">
      <UiButton @click="copy"><template #icon><Copy aria-hidden="true" /></template>Copier le diagnostic</UiButton>
      <UiButton v-if="isPlayerMissing" @click="openPlayerSetup">{{ isPreparing ? 'Suivre la préparation' : 'Préparer le lecteur' }}</UiButton>
      <UiButton v-else :loading="isChecking" @click="checkPlayer">{{ isChecking ? 'Vérification…' : `Vérifier ${isWeb ? 'VLC' : 'FFmpeg'}` }}</UiButton>
      <a v-if="isWeb && vlcCheck?.installed === false" class="ui-button" data-variant="secondary" data-size="md" :href="VLC_DOWNLOAD_URL" target="_blank" rel="noopener noreferrer">Télécharger VLC</a>
    </div>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Copy } from 'lucide-vue-next'
import type { Account } from '@/contracts'
import { checkPlayerSetup, isPreparing, openPlayerSetup, playerSetup } from '@/components/desktop/player-setup'
import { useCatalogUpdate } from '@/components/shell/catalog-update'
import { VLC_DOWNLOAD_URL, checkVlc, vlcCheck } from '@/components/shell/vlc-check'
import { getPlatform } from '@/platform'
import { useCatalogStore } from '@/stores/catalog'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { UiButton, useToast } from '@/ui'
import SettingsSection from './SettingsSection.vue'
import { describeDiagnostic } from './diagnostic'

const props = defineProps<{ account: Account }>()

const session = useSessionStore()
const catalog = useCatalogStore()
const playback = usePlaybackStore()
const preferences = usePreferencesStore()
const toast = useToast()
const { updatedAt } = useCatalogUpdate()

const isWeb = getPlatform().desktop === null
const isPlayerMissing = computed(() => !isWeb && playerSetup.value?.available === false)
const isChecking = ref(false)

const rows = computed(() => describeDiagnostic({
  version: __APP_VERSION__,
  ...(isWeb ? { vlc: vlcCheck.value } : { ffmpeg: playerSetup.value }),
  account: props.account,
  status: session.status,
  sections: { live: catalog.sections.live.data, movie: catalog.sections.movie.data, series: catalog.sections.series.data },
  updatedAt: updatedAt.value,
  errors: [session.error, catalog.sections.live.error, catalog.sections.movie.error, catalog.sections.series.error, playback.error],
  preferences: preferences.values,
  userAgent: navigator.userAgent,
}))

async function checkPlayer() {
  isChecking.value = true
  await (isWeb ? checkVlc() : checkPlayerSetup())
  isChecking.value = false
}
onMounted(checkPlayer)

async function copy() {
  try {
    await navigator.clipboard.writeText(rows.value.map(({ label, value }) => `${label} : ${value}`).join('\n'))
    toast.show({ message: 'Diagnostic copié' })
  } catch {
    toast.show({ message: 'La copie a été refusée. Sélectionnez le texte à la main.', tone: 'error' })
  }
}
</script>
