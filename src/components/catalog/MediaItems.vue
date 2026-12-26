<template>
  <div>
    <VirtualCollection
      v-slot="{ item }"
      class="scroll-mt-toolbar"
      :items="items"
      :item-key="({ id }) => id"
      :label="KIND_TEXT[kind].title"
      :sizing="sizing"
      :loading="loading"
    >
      <template v-if="kind === 'live'">
        <ChannelCard v-if="isGrid" :item="item" :siblings="items" />
        <ChannelRow v-else :item="item" :siblings="items" />
      </template>
      <PosterCard v-else-if="isGrid" :item="item" :to="detailRoute(item)" />
      <PosterRow v-else :item="item" :to="detailRoute(item)" />
    </VirtualCollection>
    <!-- A new element for each batch: an observer only speaks when something changes. -->
    <div v-if="hasMore" ref="end" :key="items.length" />
  </div>
</template>

<script setup lang="ts">
// Channels, films or series, in the layout the user chose.
import { computed, onBeforeUnmount, useTemplateRef, watch } from 'vue'
import type { CatalogItem, SectionKind } from '@/contracts'
import { useScrollContainer } from '@/composables/useScrollContainer'
import { detailRoute } from '@/router/links'
import { usePreferencesStore } from '@/stores/preferences'
import { CHANNEL_GRID, ChannelCard, ChannelRow, MEDIA_LIST, POSTER_GRID, PosterCard, PosterRow, VirtualCollection } from '@/components/media'
import { KIND_TEXT } from './texts'

const props = defineProps<{
  kind: SectionKind
  items: readonly CatalogItem[]
  /** Shows skeletons as long as `items` is empty. */
  loading?: boolean
  /** `items` is only the beginning: `more` asks for the rest when its end comes near. */
  hasMore?: boolean
}>()
const emit = defineEmits<{ more: [] }>()

const preferences = usePreferencesStore()
const isGrid = computed(() => preferences.values.layout === 'grid')
const sizing = computed(() => (!isGrid.value ? MEDIA_LIST : props.kind === 'live' ? CHANNEL_GRID : POSTER_GRID))

const container = useScrollContainer()
const end = useTemplateRef('end')
let observer: IntersectionObserver | undefined
watch(end, (element) => {
  observer?.disconnect()
  if (!element) return
  observer = new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting) emit('more') }, {
    root: container.element.value, rootMargin: '1500px',
  })
  observer.observe(element)
}, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())
</script>
