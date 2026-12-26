<template>
  <div class="screen">
    <nav class="my-list-nav" aria-label="Ma liste">
      <RouterLink v-for="tab in TABS" :key="tab.name" v-slot="{ href, navigate }" custom :to="{ name: tab.name }">
        <a :href="href" class="ui-item" :aria-current="currentName === tab.name ? 'true' : undefined" @click="navigate">{{ tab.label }}</a>
      </RouterLink>
    </nav>
    <RouterView />
  </div>
</template>

<script setup lang="ts">
// Frame shared by favourites, folders and history.
import '@/components/library/library.css'
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'

const TABS = [
  { name: 'favorites', label: 'Favoris' },
  { name: 'folders', label: 'Dossiers' },
  { name: 'history', label: 'Historique' },
]

const route = useRoute()
const currentName = computed(() => (route.name === 'folder' ? 'folders' : route.name))
</script>
