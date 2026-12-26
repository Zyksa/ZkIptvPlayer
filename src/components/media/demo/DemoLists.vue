<template>
  <div class="media-demo-list grid gap-4">
    <h1 class="text-title font-bold">Listes successives</h1>
    <template v-for="list in lists" :key="list.label">
      <h2 class="text-lead font-bold">{{ list.label }}</h2>
      <VirtualCollection v-slot="{ item }" :items="list.items" :item-key="(entry) => entry.id" :label="list.label" :sizing="list.sizing">
        <ChannelRow v-if="item.kind === 'live'" :item="item" />
        <PosterCard v-else :item="item" :to="`/fiche/${item.id}`" />
      </VirtualCollection>
    </template>
    <h2 class="text-lead font-bold">Chargement</h2>
    <VirtualCollection :items="[]" :item-key="String" label="Chargement" :sizing="POSTER_GRID" loading />
  </div>
</template>

<script setup lang="ts">
import { useScrollMemory } from '@/composables/useScrollMemory'
import { useCatalogStore } from '@/stores/catalog'
import { ChannelRow, MEDIA_LIST, POSTER_GRID, PosterCard, VirtualCollection } from '..'

const { sections } = useCatalogStore()
const lists = [
  { label: 'Films trouvés', items: sections.movie.data!.items.slice(0, 500), sizing: POSTER_GRID },
  { label: 'Chaînes trouvées', items: sections.live.data!.items.slice(0, 500), sizing: MEDIA_LIST },
  { label: 'Séries trouvées', items: sections.series.data!.items.slice(0, 500), sizing: POSTER_GRID },
]
useScrollMemory('listes')
</script>
