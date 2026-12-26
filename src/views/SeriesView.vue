<template>
  <div class="screen">
    <h1 class="screen-title">Séries</h1>
  </div>
</template>

<script setup lang="ts">
// Placeholder. Lists the series.
import type { SortOption } from '@/contracts'
import { useScrollMemory } from '@/composables/useScrollMemory'

const props = defineProps<{
  /** Folder of the provider, from `?dossier=`. Undefined: "Tous". */
  folder?: string
  /** From `?tri=`. Undefined: the order kept in the preferences. */
  sort?: SortOption
}>()

useScrollMemory(() => `series?dossier=${props.folder ?? ''}&tri=${props.sort ?? ''}`)
</script>
