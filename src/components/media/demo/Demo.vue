<template>
  <div class="media-demo">
    <header class="media-demo-top"><span class="font-bold">Cartes et listes</span></header>
    <nav class="media-demo-side" aria-label="Navigation principale">
      <RouterLink v-for="page in pages" :key="page.to" :to="page.to" class="ui-item" :aria-current="route.path === page.to ? 'page' : undefined">{{ page.label }}</RouterLink>
    </nav>
    <main ref="main" class="media-demo-main" tabindex="-1">
      <RouterView :key="route.path" />
    </main>
  </div>
  <GlobalDialogs />
  <UiToastHost />
</template>

<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { UiToastHost } from '@/ui'
import GlobalDialogs from '../GlobalDialogs.vue'

const pages = [
  { to: '/', label: 'Cartes' }, { to: '/films', label: 'Films' }, { to: '/series', label: 'Séries' },
  { to: '/tv', label: 'TV' }, { to: '/listes', label: 'Listes' },
]
const route = useRoute()
provideScrollContainer(useTemplateRef('main'))
</script>
