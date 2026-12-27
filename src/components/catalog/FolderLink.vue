<template>
  <RouterLink class="ui-item folder-link" :to="link.to" :title="link.name" :tabindex="tabindex">
    <component :is="link.icon" aria-hidden="true" />
    <span class="ui-item-label"><bdi>{{ link.name }}</bdi></span>
    <span class="ui-item-count">{{ link.note }}</span>
  </RouterLink>
</template>

<script setup lang="ts">
// Folder among search results. The note says what a folder of the provider holds, "650 films", or that it is
// one of the user's own: "Ma liste", with the picture this entry has in the navigation.
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Bookmark, Clapperboard, Film, Tv } from 'lucide-vue-next'
import { useItemTabindex } from '@/components/media'
import { folderRoute, sectionRoute } from '@/router/links'
import type { FoundFolder } from './found-folders'
import { KIND_TEXT, countOf } from './texts'

const props = defineProps<{ found: FoundFolder }>()

const ICONS = { live: Tv, movie: Film, series: Clapperboard }
const tabindex = useItemTabindex()

const link = computed(() => {
  const { found } = props
  if ('folder' in found) return { to: folderRoute(found.folder.id), icon: Bookmark, name: found.folder.name, note: 'Ma liste' }
  const { kind, category: { id, name, count } } = found
  return { to: sectionRoute(kind, { folder: id }), icon: ICONS[kind], name, note: countOf(count, KIND_TEXT[kind]) }
})
</script>
