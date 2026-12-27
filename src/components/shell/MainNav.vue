<template>
  <nav aria-label="Navigation principale" :class="tabs ? 'nav-tabs' : 'nav-side'">
    <RouterLink v-for="entry in entries" :key="entry.section" v-slot="{ href, navigate }" custom :to="entry.to">
      <a :href="href" class="ui-item" :title="tabs ? undefined : entry.label" :aria-current="currentOf(entry.section)" @click="open($event, entry.to, navigate)">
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
import { RouterLink, useRoute, useRouter, type RouteLocationRaw, type RouteMeta } from 'vue-router'
import { Bookmark, Clapperboard, Film, House, Tv } from 'lucide-vue-next'
import type { SectionKind } from '@/contracts'
import { lastFolder } from '@/components/catalog/last-folder'
import { useScrollContainer } from '@/composables/useScrollContainer'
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
const router = useRouter()
const container = useScrollContainer()
const catalog = useCatalogStore()
const library = useLibraryStore()
const numbers = new Intl.NumberFormat('fr-FR')
const countOf = (kind: SectionKind) => catalog.sections[kind].data?.items.length
/** A section opens on the folder it was left on. */
const toSection = (kind: SectionKind) => sectionRoute(kind, { folder: lastFolder(kind) })

const entries = computed<Entry[]>(() => [
  { section: 'home', label: 'Accueil', short: 'Accueil', icon: House, to: { name: 'home' } },
  { section: 'live', label: 'TV en direct', short: 'TV', icon: Tv, to: toSection('live'), count: countOf('live') },
  { section: 'movie', label: 'Films', short: 'Films', icon: Film, to: toSection('movie'), count: countOf('movie') },
  { section: 'series', label: 'Séries', short: 'Séries', icon: Clapperboard, to: toSection('series'), count: countOf('series') },
  {
    section: 'my-list', label: 'Ma liste', short: 'Ma liste', icon: Bookmark, to: { name: 'favorites' },
    count: library.favorites.length || undefined, unit: library.favorites.length > 1 ? 'favoris' : 'favori',
  },
])

/** On the screen that is already open, back to its top: the folder and the sort order do not change. */
function open(event: MouseEvent, to: RouteLocationRaw, navigate: (event: MouseEvent) => unknown) {
  const isPlain = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
  if (!isPlain || router.resolve(to).path !== route.path) return void navigate(event)
  event.preventDefault()
  if (container.element.value) container.element.value.scrollTop = 0
}

/** "page" on the screen itself, "true" on what it leads to: the page of a film is not the list of films. */
function currentOf(section: Entry['section']): 'page' | 'true' | undefined {
  if (route.meta.section !== section) return undefined
  return route.meta.parent ? 'true' : 'page'
}
</script>
