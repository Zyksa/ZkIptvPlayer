<template>
  <SettingsSection id="quitter" title="Quitter">
    <SettingRow label="Quitter ZkPlayer" help="Arrête le programme qui fait marcher cette page. Pour revenir, relancez-le depuis son icône.">
      <UiButton @click="isPlaying ? isAsking = true : quit()"><template #icon><Power aria-hidden="true" /></template>Quitter ZkPlayer</UiButton>
    </SettingRow>
    <UiDialog
      v-model:open="isAsking"
      alert
      size="sm"
      title="Quitter pendant la lecture ?"
      description="La vidéo continue dans VLC, mais ZkPlayer ne retiendra plus où vous en êtes."
    >
      <template #footer="{ close }">
        <UiButton data-autofocus @click="close">Annuler</UiButton>
        <UiButton variant="primary" @click="quit">Quitter ZkPlayer</UiButton>
      </template>
    </UiDialog>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Power } from 'lucide-vue-next'
import { quitServer } from '@/components/shell/local-server'
import { usePlaybackStore } from '@/stores/playback'
import { UiButton, UiDialog, useToast } from '@/ui'
import SettingRow from './SettingRow.vue'
import SettingsSection from './SettingsSection.vue'

const playback = usePlaybackStore()
const toast = useToast()
const isAsking = ref(false)
const isPlaying = computed(() => playback.current !== null && ['opening', 'playing', 'paused'].includes(playback.current.phase))

async function quit() {
  isAsking.value = false
  try {
    // The position reached in VLC is saved before the server that reads it stops.
    await playback.syncVlc()
    await quitServer()
  } catch {
    toast.show({ message: "ZkPlayer n'a pas pu s'arrêter. Fermez sa fenêtre pour le quitter.", tone: 'error' })
  }
}
</script>
