<template>
  <div class="screen">
    <h1 class="screen-title">{{ title }}</h1>
  </div>
</template>

<script setup lang="ts">
// Placeholder. Page of a series.
import { computed } from 'vue'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { useCatalogStore } from '@/stores/catalog'

const props = defineProps<{
  id: string
  /** From `?saison=`. Undefined: the season of the last episode played. */
  season?: number
}>()

const catalog = useCatalogStore()
const title = computed(() => catalog.itemById('series', props.id)?.title ?? 'Série')
usePageTitle(title)
useScrollMemory(() => `series/${props.id}?saison=${props.season ?? ''}`)
</script>
