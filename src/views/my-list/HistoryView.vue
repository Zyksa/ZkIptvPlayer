<template>
  <div>
    <div class="my-list-head"><div class="my-list-title"><h1 class="screen-title">Historique</h1></div></div>
    <UiState
      v-if="history.entries.length === 0"
      kind="empty"
      title="Vous n'avez encore rien regardé"
      message="Ce que vous lancez apparaît ici, avec l'endroit où vous vous êtes arrêté."
    >
      <template #icon><History class="ui-state-icon" aria-hidden="true" /></template>
      <template #actions><UiButton :to="{ name: 'home' }">Trouver quelque chose à regarder</UiButton></template>
    </UiState>
    <VirtualCollection
      v-else
      v-slot="{ item: entry }"
      :items="history.entries"
      :item-key="(entry) => entry.key"
      label="Historique"
      :sizing="isNarrow ? TALL_LIST : MEDIA_LIST"
    >
      <div class="history-row" :data-narrow="isNarrow ? '' : undefined">
        <span class="history-row-date">{{ dateOf(entry) }}</span>
        <SavedRow :media="entry.media" :to="playedRoute(entry)" :siblings="channels">
          <template #actions="{ tabindex }">
            <UiIconButton label="Retirer de l'historique" :tabindex="tabindex" @click="remove(entry)"><X aria-hidden="true" /></UiIconButton>
          </template>
        </SavedRow>
      </div>
    </VirtualCollection>
  </div>
</template>

<script setup lang="ts">
// Everything that was played, one line per series.
import '@/components/library/library.css'
import { computed } from 'vue'
import { History, X } from 'lucide-vue-next'
import { formatPlayedAt } from '@/components/library/played-at'
import SavedRow from '@/components/library/SavedRow.vue'
import { playedRoute, useAvailability } from '@/components/library/use-availability'
import { MEDIA_LIST, VirtualCollection, type CollectionSizing } from '@/components/media'
import { shortTitle } from '@/components/media/describe'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { HistoryEntry } from '@/contracts'
import { lastPlayedAt, useHistoryStore } from '@/stores/history'
import { UiButton, UiIconButton, UiState, useToast } from '@/ui'

/** The date has its own line above the row, see `.history-row`. */
const TALL_LIST: CollectionSizing = { ...MEDIA_LIST, height: () => 5.25 }

const history = useHistoryStore()
const toast = useToast()
const { channelsOf } = useAvailability()
const isNarrow = useMediaQuery('(max-width: 799px)')
const channels = computed(() => channelsOf(history.entries.map(({ media }) => media)))

function dateOf(entry: HistoryEntry): string {
  const at = lastPlayedAt(entry)
  return at === null ? '' : formatPlayedAt(at)
}

function remove(entry: HistoryEntry) {
  toast.undo(`Retiré de l'historique : ${shortTitle(entry.media)}`, history.remove(entry.key))
}

useScrollMemory('ma-liste/historique')
</script>
