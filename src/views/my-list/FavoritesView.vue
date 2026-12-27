<template>
  <div>
    <h1 class="sr-only">Favoris</h1>
    <UiState
      v-if="library.favorites.length === 0"
      kind="empty"
      title="Aucun favori pour l'instant"
      message="Le bouton en forme de cœur d'une chaîne, d'un film ou d'une série l'ajoute ici."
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
        class="my-list-rows mt-2"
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

<script setup lang="ts">
// Favourites of every kind.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Heart } from 'lucide-vue-next'
import SavedRow from '@/components/library/SavedRow.vue'
import { useAvailability } from '@/components/library/use-availability'
import { MEDIA_LIST, VirtualCollection } from '@/components/media'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { MediaKind } from '@/contracts'
import { favoritesRoute, sectionRoute } from '@/router/links'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiState, UiTabs, type TabItem } from '@/ui'

const props = defineProps<{
  /** From `?type=`. Undefined: every kind. */
  kind?: MediaKind
}>()

const KINDS: readonly { id: MediaKind; label: string }[] = [
  { id: 'live', label: 'Chaînes' },
  { id: 'movie', label: 'Films' },
  { id: 'series', label: 'Séries' },
  { id: 'episode', label: 'Épisodes' },
]

const router = useRouter()
const library = useLibraryStore()
const { channelsOf } = useAvailability()

const tabs = computed<TabItem[]>(() => [
  { id: 'all', label: 'Tout', count: library.favorites.length },
  ...KINDS.map((kind) => ({ ...kind, count: library.favorites.filter((media) => media.kind === kind.id).length })).filter(({ count }) => count > 0),
])
/** The last film was just removed: its tab is gone. */
const current = computed(() => (props.kind && tabs.value.some(({ id }) => id === props.kind) ? props.kind : 'all'))
const chosen = computed({
  get: (): string => current.value,
  set: (id) => { void router.replace(favoritesRoute(KINDS.find((kind) => kind.id === id)?.id)) },
})
const shown = computed(() => (current.value === 'all' ? library.favorites : library.favorites.filter(({ kind }) => kind === current.value)))
const channels = computed(() => channelsOf(shown.value))

useScrollMemory(() => `ma-liste/favoris?type=${current.value}`)
</script>
