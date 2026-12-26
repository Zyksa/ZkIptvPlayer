<template>
  <nav aria-label="Navigation principale" :class="tabs ? 'nav-tabs' : 'nav-side'">
    <RouterLink v-for="entry in entries" :key="entry.section" v-slot="{ href, navigate }" custom :to="entry.to">
      <a :href="href" class="ui-item" :title="tabs ? undefined : entry.label" :aria-current="currentOf(entry.section)" @click="navigate">
        <component :is="entry.icon" aria-hidden="true" />
        <span class="ui-item-label">{{ tabs ? entry.short : entry.label }}</span>
        <span v-if="!tabs && entry.count !== undefined" class="ui-item-count">
          {{ numbers.format(entry.count) }}<span v-if="entry.unit" class="sr-only">{{ ` ${entry.unit}` }}</span>
        </span>
      </a>
    </RouterLink>
  </nav>
</template>

<script setup lang="ts">
import { computed, type Component } from 'vue'
import { RouterLink, useRoute, type RouteLocationRaw, type RouteMeta } from 'vue-router'
import { Bookmark, Clapperboard, Film, House, Tv } from 'lucide-vue-next'
import type { SectionKind } from '@/contracts'
import { sectionRoute } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { useLibraryStore } from '@/stores/library'

defineProps<{
  /** Bar at the bottom of a narrow window, with short names. */
  tabs?: boolean
}>()

interface Entry {
  section: NonNullable<RouteMeta['section']>
  label: string
  short: string
  icon: Component
  to: RouteLocationRaw
  /** Undefined until the real number is known: a zero would say "empty". */
  count?: number
  unit?: string
}

const route = useRoute()
const catalog = useCatalogStore()
const library = useLibraryStore()
const numbers = new Intl.NumberFormat('fr-FR')
const countOf = (kind: SectionKind) => catalog.sections[kind].data?.items.length

const entries = computed<Entry[]>(() => [
  { section: 'home', label: 'Accueil', short: 'Accueil', icon: House, to: { name: 'home' } },
  { section: 'live', label: 'TV en direct', short: 'TV', icon: Tv, to: sectionRoute('live'), count: countOf('live') },
  { section: 'movie', label: 'Films', short: 'Films', icon: Film, to: sectionRoute('movie'), count: countOf('movie') },
  { section: 'series', label: 'Séries', short: 'Séries', icon: Clapperboard, to: sectionRoute('series'), count: countOf('series') },
  {
    section: 'my-list', label: 'Ma liste', short: 'Ma liste', icon: Bookmark, to: { name: 'favorites' },
    count: library.favorites.length || undefined, unit: library.favorites.length > 1 ? 'favoris' : 'favori',
  },
])

/** "page" on the screen itself, "true" on what it leads to: the page of a film is not the list of films. */
function currentOf(section: Entry['section']): 'page' | 'true' | undefined {
  if (route.meta.section !== section) return undefined
  return route.meta.parent ? 'true' : 'page'
}
</script>
