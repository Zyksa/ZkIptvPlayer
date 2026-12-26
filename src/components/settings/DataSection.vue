<template>
  <SettingsSection id="donnees" title="Données">
    <SettingRow label="Exporter mes données" help="Favoris, dossiers et historique dans un fichier. Il ne contient ni vos identifiants, ni l'adresse de votre serveur.">
      <UiButton aria-label="Exporter mes données" @click="exportFile">Exporter</UiButton>
    </SettingRow>
    <SettingRow label="Importer mes données" help="Le contenu du fichier s'ajoute à ce que vous avez déjà.">
      <template #note>
        <div role="alert"><p v-if="importError" class="ui-field-error"><CircleAlert aria-hidden="true" />{{ importError }}</p></div>
      </template>
      <input ref="file" type="file" accept=".json,application/json" hidden @change="readFile">
      <UiButton aria-label="Importer mes données" @click="file?.click()">Importer</UiButton>
    </SettingRow>
    <SettingRow label="Effacer l'historique" :help="hasHistory ? 'Oublie ce que vous avez regardé et où vous en étiez. Vos favoris restent.' : 'Votre historique est vide.'">
      <UiButton aria-label="Effacer l'historique" :disabled="!hasHistory" @click="clearHistory">Effacer</UiButton>
    </SettingRow>
    <SettingRow label="Se déconnecter et effacer mes données" help="Retire ce compte de cet ordinateur, avec ses favoris, ses dossiers et son historique.">
      <UiButton aria-label="Se déconnecter et effacer mes données" @click="askSignOut({ eraseData: true })">Se déconnecter et effacer</UiButton>
    </SettingRow>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed, ref, useTemplateRef } from 'vue'
import { CircleAlert } from 'lucide-vue-next'
import { askSignOut } from '@/components/shell/sign-out'
import { activeData } from '@/stores/account-data'
import { useHistoryStore } from '@/stores/history'
import { UiButton, useToast } from '@/ui'
import SettingRow from './SettingRow.vue'
import SettingsSection from './SettingsSection.vue'
import { downloadData, importData } from './data-file'

const history = useHistoryStore()
const toast = useToast()
const file = useTemplateRef('file')
const importError = ref('')

const hasHistory = computed(() => history.entries.length > 0 || Object.keys(activeData.value.watched).length > 0)

function exportFile() {
  downloadData()
  toast.show({ message: 'Fichier exporté dans vos téléchargements' })
}

async function readFile() {
  const input = file.value
  const chosen = input?.files?.[0]
  if (!input || !chosen) return
  importError.value = ''
  const isRead = await importData(chosen)
  // Choosing the same file again must count as a change.
  input.value = ''
  if (!isRead) importError.value = "Ce fichier n'est pas un export de ZkPlayer, ou il est abîmé. Rien n'a été modifié."
  else toast.show({ message: `Données importées. ${summary()}` })
}

function summary(): string {
  const { favorites, folders } = activeData.value
  const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`
  return `Vous avez maintenant ${plural(favorites.length, 'favori')} et ${plural(folders.length, 'dossier')}.`
}

function clearHistory() {
  toast.undo('Historique effacé', history.clear())
}
</script>
