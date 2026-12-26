<template>
  <RouterLink class="ui-item folder-link" :to="sectionRoute(kind, { folder: category.id })" :title="category.name" :tabindex="tabindex">
    <component :is="ICONS[kind]" aria-hidden="true" />
    <span class="ui-item-label"><bdi>{{ category.name }}</bdi></span>
    <span class="ui-item-count">{{ countOf(category.count, KIND_TEXT[kind]) }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
// Folder of the provider among search results. The number says what it holds: "650 films".
import { RouterLink } from 'vue-router'
import { Clapperboard, Film, Tv } from 'lucide-vue-next'
import type { CatalogCategory, SectionKind } from '@/contracts'
import { useItemTabindex } from '@/components/media'
import { sectionRoute } from '@/router/links'
import { KIND_TEXT, countOf } from './texts'

defineProps<{ kind: SectionKind; category: CatalogCategory }>()

const ICONS = { live: Tv, movie: Film, series: Clapperboard }
const tabindex = useItemTabindex()
</script>
