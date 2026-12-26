<template>
  <div class="screen">
    <h1 class="screen-title">Recherche</h1>
    <p v-if="!text" class="mt-2 text-muted">Tapez un titre, une chaîne ou un dossier.</p>
    <!-- The arrow and Enter keys of the search field lead to the first link or button in here. -->
    <div v-else data-search-results class="mt-2">
      <p class="text-muted">Recherche de « {{ text }} »</p>
    </div>
  </div>
</template>

<script setup lang="ts">
// Placeholder. The field is in the top bar: it writes `text`, already delayed while typing.
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { SearchType } from '@/router/links'

const props = defineProps<{
  text: string
  /** Tab, from `?type=`. Undefined: "Tout". */
  type?: SearchType
  /** Folder the search is limited to, from `?dans=`, within the section given by `type`. */
  folder?: string
}>()

useScrollMemory(() => `recherche?q=${props.text}&type=${props.type ?? ''}&dans=${props.folder ?? ''}`)
</script>
