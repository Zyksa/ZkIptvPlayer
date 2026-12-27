<template>
  <UiDialog v-model:open="isNaming" :title="renamed ? 'Renommer le dossier' : 'Nouveau dossier'" size="sm">
    <form :id="formId" novalidate @submit.prevent="saveName">
      <UiField v-model="name" label="Nom du dossier" placeholder="Soirées" autocomplete="off" data-autofocus :maxlength="MAX_FOLDER_NAME" :error="error" @update:model-value="error = null" />
    </form>
    <template #footer="{ close }">
      <UiButton @click="close">Annuler</UiButton>
      <UiButton variant="primary" type="submit" :form="formId">{{ renamed ? 'Renommer' : 'Créer' }}</UiButton>
    </template>
  </UiDialog>

  <UiDialog v-model:open="isRemoving" alert size="sm" :title="`Supprimer «\u00a0${removed?.name ?? ''}\u00a0» ?`" :description="removalText">
    <template #footer="{ close }">
      <UiButton data-autofocus @click="close">Annuler</UiButton>
      <UiButton variant="danger" @click="confirmRemoval">Supprimer</UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
// Creating, renaming and deleting a folder. Each dialog keeps the folder it was opened for.
import { computed, nextTick, ref, shallowRef, useId } from 'vue'
import { FOLDER_ERROR } from '@/components/media/use-library-actions'
import type { CustomFolder } from '@/contracts'
import { MAX_FOLDER_NAME } from '@/storage'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiDialog, UiField, useToast } from '@/ui'

const emit = defineEmits<{ created: [id: string]; removed: [id: string] }>()

const library = useLibraryStore()
const toast = useToast()
const formId = useId()

const isNaming = ref(false)
/** null: a new folder. */
const renamed = shallowRef<CustomFolder | null>(null)
const name = ref('')
const error = ref<string | null>(null)

function askName(folder: CustomFolder | null) {
  renamed.value = folder
  name.value = folder?.name ?? ''
  error.value = null
  isNaming.value = true
}

async function saveName() {
  const result = renamed.value ? library.renameFolder(renamed.value.id, name.value) : library.createFolder(name.value)
  if (!result.ok) {
    error.value = FOLDER_ERROR[result.reason]
    return
  }
  isNaming.value = false
  // The dialog gives the focus back first: the page may change right after.
  await nextTick()
  if (!renamed.value && 'id' in result) emit('created', String(result.id))
}

const isRemoving = ref(false)
const removed = shallowRef<CustomFolder | null>(null)
const removalText = computed(() => {
  const count = removed.value?.items.length ?? 0
  if (count === 0) return 'Ce dossier est vide.'
  return count === 1
    ? 'L\'élément qu\'il contient reste disponible dans le catalogue.'
    : `Les ${count} éléments qu'il contient restent disponibles dans le catalogue.`
})

function askRemoval(folder: CustomFolder) {
  removed.value = folder
  isRemoving.value = true
}

async function confirmRemoval() {
  const folder = removed.value
  isRemoving.value = false
  if (!folder) return
  await nextTick()
  toast.undo(`Dossier supprimé : ${folder.name}`, library.deleteFolder(folder.id))
  emit('removed', folder.id)
}

defineExpose({
  create: () => askName(null),
  rename: (folder: CustomFolder) => askName(folder),
  remove: askRemoval,
})
</script>
