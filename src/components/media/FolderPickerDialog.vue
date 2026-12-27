<template>
  <UiDialog v-model:open="isOpen" title="Ajouter à un dossier" :description="media ? shortTitle(media) : undefined" size="sm" @closed="reset">
    <ul v-if="library.folders.length > 0 && media" class="folder-picker-list">
      <li v-for="folder in library.folders" :key="folder.id">
        <UiCheckbox
          class="folder-picker-row"
          :model-value="library.isInFolder(folder.id, media.key)"
          @update:model-value="toggle(folder.id, folder.name)"
        >
          <span class="folder-picker-name">{{ folder.name }}</span>
          <span class="folder-picker-count">{{ countOf(folder.items.length) }}</span>
        </UiCheckbox>
      </li>
    </ul>
    <form class="folder-picker-form" novalidate @submit.prevent="create">
      <UiField v-model="name" label="Nouveau dossier" placeholder="Soirées" autocomplete="off" :maxlength="MAX_FOLDER_NAME" :error="error" @update:model-value="error = null">
        <template #trailing><UiButton type="submit" variant="quiet">Créer</UiButton></template>
      </UiField>
    </form>
    <template #footer="{ close }"><UiButton variant="primary" @click="close">Terminé</UiButton></template>
  </UiDialog>
</template>

<script setup lang="ts">
// Each tick is saved at once and can be undone from its notification, which stays usable above the dialog.
import './media.css'
import { computed, ref } from 'vue'
import { useFolderPicker } from '@/composables/useFolderPicker'
import { MAX_FOLDER_NAME } from '@/storage'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiCheckbox, UiDialog, UiField, useToast } from '@/ui'
import { shortTitle } from './describe'
import { FOLDER_ERROR } from './use-library-actions'

const library = useLibraryStore()
const picker = useFolderPicker()
const toast = useToast()

const media = computed(() => picker.media.value)
const isOpen = computed({
  get: () => picker.isOpen.value,
  set: (open) => { if (!open) picker.close() },
})

const name = ref('')
const error = ref<string | null>(null)

const countOf = (count: number) => (count === 0 ? 'Vide' : `${count} élément${count > 1 ? 's' : ''}`)

function toggle(folderId: string, folderName: string) {
  const target = media.value
  if (!target) return
  const { isIn, undo } = library.toggleInFolder(folderId, target)
  toast.undo(`${isIn ? 'Ajouté à' : 'Retiré de'} ${folderName} : ${shortTitle(target)}`, undo)
}

function create() {
  const target = media.value
  if (!target) return
  const wanted = name.value
  const result = library.createFolder(wanted, target)
  if (!result.ok) {
    error.value = FOLDER_ERROR[result.reason]
    return
  }
  reset()
  const created = library.folders.find(({ id }) => id === result.id)
  toast.undo(`Ajouté à ${created?.name ?? wanted} : ${shortTitle(target)}`, result.undo)
}

function reset() {
  name.value = ''
  error.value = null
}
</script>
