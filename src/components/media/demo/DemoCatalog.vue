<template>
  <div class="media-demo-toolbar">
    <h1 class="text-title font-bold">{{ title }} <span class="text-body font-normal text-muted">{{ items.length.toLocaleString('fr-FR') }}</span></h1>
    <CategoryPicker v-model="folder" class="media-demo-folder-menu" variant="menu" :kind="section" />
    <UiIconButton :label="layout === 'grid' ? 'Afficher en liste' : 'Afficher en grille'" @click="layout = layout === 'grid' ? 'list' : 'grid'">
      <component :is="layout === 'grid' ? List : LayoutGrid" aria-hidden="true" />
    </UiIconButton>
  </div>
  <div class="media-demo-catalog">
    <div class="media-demo-folders"><CategoryPicker v-model="folder" :kind="section" /></div>
    <div class="media-demo-list">
      <VirtualCollection v-slot="{ item }" class="scroll-mt-toolbar" :items="items" :item-key="(entry) => entry.id" :label="title" :sizing="sizing">
        <template v-if="section === 'live'">
          <ChannelCard v-if="layout === 'grid'" :item="item" :siblings="items" />
          <ChannelRow v-else :item="item" :siblings="items" />
        </template>
        <PosterCard v-else-if="layout === 'grid'" :item="item" :to="`/fiche/${item.id}`" />
        <PosterRow v-else :item="item" :to="`/fiche/${item.id}`" />
      </VirtualCollection>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { LayoutGrid, List } from 'lucide-vue-next'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { useCatalogStore } from '@/stores/catalog'
import { UiIconButton } from '@/ui'
import {
  CHANNEL_GRID, CategoryPicker, ChannelCard, ChannelRow, MEDIA_LIST, POSTER_GRID, PosterCard, PosterRow, VirtualCollection,
} from '..'

const props = defineProps<{ kind: 'films' | 'series' | 'tv' }>()

const section = ({ films: 'movie', series: 'series', tv: 'live' } as const)[props.kind]
const title = { films: 'Films', series: 'Séries', tv: 'TV en direct' }[props.kind]
const query = useRoute().query
const folder = ref<string | null>(null)
const layout = ref<'grid' | 'list'>(query.vue === 'liste' || (props.kind === 'tv' && query.vue !== 'grille') ? 'list' : 'grid')
const items = computed(() => useCatalogStore().list(section, folder.value, 'name_asc'))
const sizing = computed(() => (layout.value === 'list' ? MEDIA_LIST : section === 'live' ? CHANNEL_GRID : POSTER_GRID))

useScrollMemory(() => `${props.kind}|${folder.value}`)
</script>
