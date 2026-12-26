<template>
  <div>
    <div class="my-list-head">
      <div class="my-list-title"><h1 class="screen-title">Dossiers</h1></div>
      <UiButton v-if="library.folders.length > 0" @click="dialogs?.create()">
        <template #icon><FolderPlus aria-hidden="true" /></template>
        Nouveau dossier
      </UiButton>
    </div>
    <UiState
      v-if="library.folders.length === 0"
      kind="empty"
      title="Rangez ce qui va ensemble"
      message="Un dossier peut mélanger des chaînes, des films et des séries. Par exemple «&nbsp;Soirées&nbsp;» ou «&nbsp;Enfants&nbsp;»."
    >
      <template #icon><Folder class="ui-state-icon" aria-hidden="true" /></template>
      <template #actions><UiButton variant="primary" @click="dialogs?.create()">Créer un dossier</UiButton></template>
    </UiState>
    <ul v-else class="folder-grid" role="list" aria-label="Dossiers">
      <li v-for="folder in library.folders" :key="folder.id">
        <FolderCard :folder="folder">
          <UiMenu :label="`Actions pour ${folder.name}`" align="end" :items="ACTIONS" @select="choose($event, folder)">
            <template #trigger="{ props: trigger }">
              <UiIconButton v-bind="trigger" :label="`Actions pour ${folder.name}`"><EllipsisVertical aria-hidden="true" /></UiIconButton>
            </template>
          </UiMenu>
        </FolderCard>
      </li>
    </ul>
    <FolderDialogs ref="dialogs" @created="router.push(folderRoute($event))" />
  </div>
</template>

<script setup lang="ts">
// The user's own folders.
import { useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { EllipsisVertical, Folder, FolderPlus, Pencil, Trash2 } from 'lucide-vue-next'
import FolderCard from '@/components/library/FolderCard.vue'
import FolderDialogs from '@/components/library/FolderDialogs.vue'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { CustomFolder } from '@/contracts'
import { folderRoute } from '@/router/links'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiIconButton, UiMenu, UiState, type MenuItem } from '@/ui'

const ACTIONS: readonly MenuItem[] = [
  { id: 'rename', label: 'Renommer', icon: Pencil },
  { id: 'remove', label: 'Supprimer', icon: Trash2, danger: true, separated: true },
]

const router = useRouter()
const library = useLibraryStore()
const dialogs = useTemplateRef('dialogs')

function choose(action: string, folder: CustomFolder) {
  if (action === 'rename') dialogs.value?.rename(folder)
  else dialogs.value?.remove(folder)
}

useScrollMemory('ma-liste/dossiers')
</script>
