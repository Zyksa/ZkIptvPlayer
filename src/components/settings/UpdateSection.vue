<template>
  <SettingsSection id="mises-a-jour" title="Mises à jour">
    <SettingRow :label="`ZkPlayer ${version}`">
      <template #note><p class="setting-help" role="status">{{ result.text }}</p></template>
      <a v-if="result.url" class="ui-button" data-variant="secondary" data-size="md" :href="result.url" target="_blank" rel="noopener noreferrer">Voir la nouvelle version</a>
      <UiButton :loading="result.isChecking" :disabled="result.isInstalling" @click="check">{{ result.isChecking ? 'Vérification…' : 'Vérifier maintenant' }}</UiButton>
    </SettingRow>
    <UiSwitch
      :model-value="preferences.values.checkUpdates"
      label="Vérifier automatiquement"
      help="À l'ouverture, ZkPlayer regarde si une nouvelle version existe. Rien ne s'installe sans votre accord."
      @update:model-value="preferences.update({ checkUpdates: $event })"
    />
  </SettingsSection>
</template>

<script setup lang="ts">
import { usePreferencesStore } from '@/stores/preferences'
import { UiButton, UiSwitch } from '@/ui'
import SettingRow from './SettingRow.vue'
import SettingsSection from './SettingsSection.vue'
import { useUpdateCheck } from './update-check'

const preferences = usePreferencesStore()
const { version, result, check } = useUpdateCheck()
</script>
