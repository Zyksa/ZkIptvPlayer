<template>
  <SettingsSection id="affichage" title="Affichage">
    <UiSwitch
      :model-value="preferences.values.uiScale === 'large'"
      label="Affichage agrandi"
      help="Agrandit les textes, les boutons et les affiches."
      @update:model-value="preferences.update({ uiScale: $event ? 'large' : 'normal' })"
    />
    <UiSwitch
      v-if="hasGuide"
      :model-value="preferences.values.showEpg"
      label="Programme TV"
      help="Montre l'émission en cours et la suivante sur chaque chaîne."
      @update:model-value="preferences.update({ showEpg: $event })"
    />
  </SettingsSection>
</template>

<script setup lang="ts">
import { usePreferencesStore } from '@/stores/preferences'
import { UiSwitch } from '@/ui'
import SettingsSection from './SettingsSection.vue'

defineProps<{
  /** A playlist never comes with a guide. */
  hasGuide: boolean
}>()

const preferences = usePreferencesStore()
</script>
