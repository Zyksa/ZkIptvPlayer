<template>
  <SettingsSection id="lecture" title="Lecture">
    <UiSwitch
      :model-value="preferences.values.autoPlayNext"
      label="Enchaîner les épisodes"
      :help="isWeb
        ? 'VLC lance l\'épisode suivant à la fin du précédent. S\'applique au prochain épisode que vous lancez.'
        : 'L\'épisode suivant démarre à la fin du précédent.'"
      @update:model-value="preferences.update({ autoPlayNext: $event })"
    />
    <UiSelect
      :model-value="preferences.values.bufferLevel"
      class="setting-select"
      label="Réserve de lecture"
      help="Ce que ZkPlayer reçoit d'avance. Une réserve plus longue évite les coupures, mais la vidéo démarre moins vite. S'applique à la prochaine vidéo."
      :options="BUFFERS"
      @update:model-value="preferences.update({ bufferLevel: $event })"
    />
    <UiSelect
      :model-value="preferences.values.seekStep"
      class="setting-select"
      label="Avancer ou reculer de"
      help="Pour les boutons de lecture et les flèches du clavier."
      :options="STEPS"
      @update:model-value="preferences.update({ seekStep: $event })"
    />
    <UiSwitch
      :model-value="preferences.values.hardwareDecoding"
      label="Utiliser la carte graphique"
      :help="`Elle soulage le processeur, surtout en 4K. Désactivez ce réglage si l'image se fige ou se déforme. S'applique à la prochaine ${isWeb ? 'ouverture de VLC' : 'vidéo'}.`"
      @update:model-value="preferences.update({ hardwareDecoding: $event })"
    />
  </SettingsSection>
</template>

<script setup lang="ts">
import type { Preferences } from '@/contracts'
import { getPlatform } from '@/platform'
import { usePreferencesStore } from '@/stores/preferences'
import { UiSelect, UiSwitch, type SelectOption } from '@/ui'
import SettingsSection from './SettingsSection.vue'
import { BUFFER_LABELS } from './diagnostic'

const LEVELS: readonly Preferences['bufferLevel'][] = ['short', 'normal', 'long', 'very_long']
const BUFFERS: SelectOption<Preferences['bufferLevel']>[] = LEVELS.map((value) => ({ value, label: BUFFER_LABELS[value] }))
const STEPS: SelectOption<Preferences['seekStep']>[] = ([10, 15, 30] as const).map((value) => ({ value, label: `${value} secondes` }))

const preferences = usePreferencesStore()
const isWeb = getPlatform().capabilities.vlcRemote
</script>
