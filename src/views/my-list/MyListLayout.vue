<template>
  <div class="screen">
    <nav class="flex flex-wrap gap-1 pb-3" aria-label="Ma liste">
      <RouterLink v-for="tab in TABS" :key="tab.name" class="ui-item !w-auto" :to="{ name: tab.name }" aria-current-value="true">{{ tab.label }}</RouterLink>
    </nav>
    <RouterView />
  </div>
</template>

<script setup lang="ts">
// Placeholder. Frame shared by favourites, folders and history.
import { RouterLink, RouterView } from 'vue-router'

const TABS = [
  { name: 'favorites', label: 'Favoris' },
  { name: 'folders', label: 'Dossiers' },
  { name: 'history', label: 'Historique' },
]
</script>
