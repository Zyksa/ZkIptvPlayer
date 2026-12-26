<template>
  <div class="screen">
    <h1 class="screen-title">{{ title }}</h1>
  </div>
</template>

<script setup lang="ts">
// Placeholder. Page of a film.
import { computed } from 'vue'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { useCatalogStore } from '@/stores/catalog'

const props = defineProps<{ id: string }>()

const catalog = useCatalogStore()
const title = computed(() => catalog.itemById('movie', props.id)?.title ?? 'Film')
usePageTitle(title)
useScrollMemory(() => `films/${props.id}`)
</script>
