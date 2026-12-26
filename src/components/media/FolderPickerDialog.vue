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
  const isIn = library.toggleInFolder(folderId, target)
  toast.undo(`${isIn ? 'Ajouté à' : 'Retiré de'} ${folderName} : ${shortTitle(target)}`, () => {
    // It may have been changed again from the dialog since.
    if (library.isInFolder(folderId, target.key) === isIn) library.toggleInFolder(folderId, target)
  })
}

function create() {
  const target = media.value
  if (!target) return
  const wanted = name.value
  const result = library.createFolder(wanted)
  if (!result.ok) {
    error.value = result.reason === 'empty' ? 'Donnez un nom au dossier.' : 'Vous avez déjà un dossier de ce nom.'
    return
  }
  const { id } = result
  library.toggleInFolder(id, target)
  reset()
  const created = library.folders.find((folder) => folder.id === id)
  toast.undo(`Ajouté à ${created?.name ?? wanted} : ${shortTitle(target)}`, () => {
    const folder = library.folders.find((known) => known.id === id)
    if (folder?.items.every((item) => item.key === target.key)) library.deleteFolder(id)
    else if (library.isInFolder(id, target.key)) library.toggleInFolder(id, target)
  })
}

function reset() {
  name.value = ''
  error.value = null
}
</script>
