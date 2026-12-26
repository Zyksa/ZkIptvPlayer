<template>
  <h1 class="screen-title">{{ name }}</h1>
</template>

<script setup lang="ts">
// Placeholder. Content of one of the user's own folders.
import { computed } from 'vue'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { useLibraryStore } from '@/stores/library'

const props = defineProps<{ id: string }>()

const library = useLibraryStore()
const name = computed(() => library.folders.find(({ id }) => id === props.id)?.name ?? 'Dossier')
usePageTitle(name)
useScrollMemory(() => `ma-liste/dossiers/${props.id}`)
</script>
