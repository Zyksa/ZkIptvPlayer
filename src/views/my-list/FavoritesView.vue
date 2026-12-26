<template>
  <div>
    <div class="my-list-head"><div class="my-list-title"><h1 class="screen-title">Favoris</h1></div></div>
    <UiState
      v-if="library.favorites.length === 0"
      kind="empty"
      title="Aucun favori pour l'instant"
      message="Touchez le cœur d'une chaîne, d'un film ou d'une série pour le retrouver ici."
    >
      <template #icon><Heart class="ui-state-icon" aria-hidden="true" /></template>
      <template #actions>
        <UiButton :to="sectionRoute('live')">Voir les chaînes</UiButton>
        <UiButton :to="sectionRoute('movie')">Voir les films</UiButton>
      </template>
    </UiState>
    <UiTabs v-else v-model="chosen" label="Type de favori" :tabs="tabs">
      <VirtualCollection
        :key="current"
        v-slot="{ item }"
        class="mt-2"
        :items="shown"
        :item-key="(media) => media.key"
        label="Favoris"
        :sizing="MEDIA_LIST"
      >
        <SavedRow :media="item" :siblings="channels" />
      </VirtualCollection>
    </UiTabs>
  </div>
</template>

<script lang="ts">
type Filter = MediaKind | 'all'
/** Kept while the application is open: coming back from a page gives the same list. */
const filter = ref<Filter>('all')
</script>

<script setup lang="ts">
// Favourites of every kind.
import { computed, ref } from 'vue'
import { Heart } from 'lucide-vue-next'
import SavedRow from '@/components/library/SavedRow.vue'
import { useAvailability } from '@/components/library/use-availability'
import { MEDIA_LIST, VirtualCollection } from '@/components/media'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { MediaKind } from '@/contracts'
import { sectionRoute } from '@/router/links'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiState, UiTabs, type TabItem } from '@/ui'

const KINDS: readonly { id: MediaKind; label: string }[] = [
  { id: 'live', label: 'Chaînes' },
  { id: 'movie', label: 'Films' },
  { id: 'series', label: 'Séries' },
  { id: 'episode', label: 'Épisodes' },
]

const library = useLibraryStore()
const { channelsOf } = useAvailability()

const tabs = computed<TabItem[]>(() => [
  { id: 'all', label: 'Tout', count: library.favorites.length },
  ...KINDS.map((kind) => ({ ...kind, count: library.favorites.filter((media) => media.kind === kind.id).length })).filter(({ count }) => count > 0),
])
/** The last film was just removed: its tab is gone. */
const current = computed<Filter>(() => (tabs.value.some(({ id }) => id === filter.value) ? filter.value : 'all'))
const chosen = computed({ get: () => current.value as string, set: (id) => { filter.value = id as Filter } })
const shown = computed(() => (current.value === 'all' ? library.favorites : library.favorites.filter(({ kind }) => kind === current.value)))
const channels = computed(() => channelsOf(shown.value))

useScrollMemory(() => `ma-liste/favoris?type=${current.value}`)
</script>
