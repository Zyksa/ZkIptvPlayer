<template>
  <UiState v-if="!folder" kind="empty" title="Ce dossier n'existe plus">
    <template #icon><h1 class="sr-only">Dossier introuvable</h1></template>
    <template #actions><UiButton :to="{ name: 'folders' }">Voir mes dossiers</UiButton></template>
  </UiState>
  <div v-else>
    <div class="my-list-head">
      <div class="my-list-title">
        <h1>{{ folder.name }}</h1>
        <p class="my-list-count">{{ countOf(folder.items.length) }}</p>
      </div>
      <div class="my-list-actions">
        <UiButton @click="dialogs?.rename(folder)"><template #icon><Pencil aria-hidden="true" /></template>Renommer</UiButton>
        <UiButton @click="dialogs?.remove(folder)"><template #icon><Trash2 aria-hidden="true" /></template>Supprimer</UiButton>
      </div>
    </div>
    <UiState
      v-if="folder.items.length === 0"
      kind="empty"
      title="Ce dossier est vide"
      message="Sur la fiche d'un film ou d'une série, ou à côté d'une chaîne, choisissez «&nbsp;Ajouter à un dossier&nbsp;»."
    >
      <template #actions>
        <UiButton :to="sectionRoute('movie')">Voir les films</UiButton>
        <UiButton :to="sectionRoute('series')">Voir les séries</UiButton>
      </template>
    </UiState>
    <VirtualCollection v-else v-slot="{ item }" class="my-list-rows" :items="folder.items" :item-key="(media) => media.key" :label="`Contenu de ${folder.name}`" :sizing="MEDIA_LIST">
      <SavedRow :media="item" :siblings="channels">
        <template #actions="{ tabindex }">
          <UiIconButton label="Retirer du dossier" :tabindex="tabindex" @click="remove(item)"><X aria-hidden="true" /></UiIconButton>
        </template>
      </SavedRow>
    </VirtualCollection>
    <FolderDialogs ref="dialogs" @removed="router.replace({ name: 'folders' })" />
  </div>
</template>

<script setup lang="ts">
// Content of one of the user's own folders.
import { computed, useTemplateRef } from 'vue'
import { useRouter } from 'vue-router'
import { Pencil, Trash2, X } from 'lucide-vue-next'
import { countOf } from '@/components/library/count'
import FolderDialogs from '@/components/library/FolderDialogs.vue'
import SavedRow from '@/components/library/SavedRow.vue'
import { useAvailability } from '@/components/library/use-availability'
import { MEDIA_LIST, VirtualCollection } from '@/components/media'
import { shortTitle } from '@/components/media/describe'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { SavedMedia } from '@/contracts'
import { sectionRoute } from '@/router/links'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiIconButton, UiState, useToast } from '@/ui'

const props = defineProps<{ id: string }>()

const router = useRouter()
const library = useLibraryStore()
const toast = useToast()
const { channelsOf } = useAvailability()
const dialogs = useTemplateRef('dialogs')

const folder = computed(() => library.folders.find(({ id }) => id === props.id))
const channels = computed(() => channelsOf(folder.value?.items ?? []))

function remove(media: SavedMedia) {
  const target = folder.value
  if (!target) return
  library.toggleInFolder(target.id, media)
  toast.undo(`Retiré de ${target.name} : ${shortTitle(media)}`, () => {
    if (!library.isInFolder(target.id, media.key)) library.toggleInFolder(target.id, media)
  })
}

usePageTitle(() => folder.value?.name)
useScrollMemory(() => `ma-liste/dossiers/${props.id}`)
</script>
