<template>
  <div ref="root" class="search-groups" @keydown="onKeydown">
    <template v-for="group in groups" :key="group">
      <MediaRail
        v-if="group === 'folders'"
        title="Dossiers"
        :items="folders.slice(0, MAX_IN_ROW)"
        :item-key="folderKey"
        :item-width="16"
        :to="seeAll('folders', folders.length)"
      >
        <template #default="{ item }"><FolderLink :found="item" /></template>
      </MediaRail>
      <section v-else-if="onlyKind" class="search-only">
        <h2 v-if="groups.length > 1" class="media-rail-title">{{ KIND_TEXT[group].group }}</h2>
        <MediaItems
          :kind="group"
          :items="shown.result.items[group]"
          :has-more="shown.result.items[group].length < shown.result.counts[group]"
          @more="emit('more')"
        />
      </section>
      <MediaRail
        v-else
        :title="KIND_TEXT[group].group"
        :items="shown.result.items[group].slice(0, MAX_IN_ROW)"
        :item-key="({ id }) => id"
        :item-width="group === 'live' ? RAIL_WIDTH.channel : RAIL_WIDTH.poster"
        :to="seeAll(group, shown.result.counts[group])"
      >
        <template #default="{ item }">
          <ChannelCard v-if="group === 'live'" :item="item" :siblings="shown.result.items.live" />
          <PosterCard v-else :item="item" :to="detailRoute(item)" />
        </template>
      </MediaRail>
    </template>
  </div>
</template>

<script setup lang="ts">
// Tab "Tout": one row per kind, the closest first. With a single kind, its whole list.
import { computed, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { SortOption } from '@/contracts'
import { ChannelCard, MediaRail, PosterCard, RAIL_WIDTH } from '@/components/media'
import type { ResultGroup } from '@/domain/search'
import { detailRoute, searchRoute, type SearchType } from '@/router/links'
import FolderLink from './FolderLink.vue'
import MediaItems from './MediaItems.vue'
import { folderKey, type FoundFolder } from './found-folders'
import { KIND_TEXT } from './texts'
import type { ShownResults } from './use-catalog-search'

const props = defineProps<{
  shown: ShownResults
  /** The user's own ones, then those of the provider. */
  folders: readonly FoundFolder[]
  /** Order of the titles, kept by "Tout voir". */
  sort?: SortOption
}>()
const emit = defineEmits<{ more: [] }>()

const MAX_IN_ROW = 20

/** A folder made by the user under that name is what they are looking for. */
const ranked = computed<ResultGroup[]>(() => (props.folders.some((found) => 'folder' in found)
  ? ['folders', ...props.shown.groups.filter((group) => group !== 'folders')]
  : props.shown.groups))
const onlyKind = computed(() => ranked.value.filter((group) => group !== 'folders').length === 1)
/** Nothing can be found under a list of hundreds of films. */
const groups = computed(() => (onlyKind.value ? [...ranked.value].sort((a, b) => Number(b === 'folders') - Number(a === 'folders')) : ranked.value))

/** Replaces the address, as the tabs do: Escape still leads to the screen the search started from. */
const seeAll = (type: SearchType, count: number): RouteLocationRaw | undefined =>
  (count > MAX_IN_ROW ? { ...(searchRoute(props.shown.result.text, { type, sort: props.sort }) as object), replace: true } : undefined)

const root = useTemplateRef('root')

/** Left and right belong to the row. Up and down go from one row to the next, and back to the search field. */
function onKeydown(event: KeyboardEvent) {
  const direction = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (!direction || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
  const lists = [...root.value?.querySelectorAll('ul') ?? []]
  const current = lists.findIndex((list) => list.contains(event.target as Node))
  if (current < 0) return
  event.preventDefault()
  const target = current + direction < 0
    ? document.querySelector<HTMLElement>('[role="search"] input')
    : lists[current + direction]?.querySelector<HTMLElement>(':is(a[href], button):not([tabindex="-1"])')
  target?.focus()
}

// ---------------------------------------------------------------- place in each row

const rows = () => [...root.value?.querySelectorAll('ul.media-rail-track') ?? []].map((element, i) => ({ element, id: `${i}` }))
onMounted(() => { for (const { element, id } of rows()) element.scrollLeft = props.shown.offsets.get(id) ?? 0 })
// Another search starts from the left again. The same one, after an update of the catalog, stays where it is.
watch(() => props.shown.offsets, () => { for (const { element } of rows()) element.scrollLeft = 0 }, { flush: 'post' })
onBeforeUnmount(() => { for (const { element, id } of rows()) props.shown.offsets.set(id, element.scrollLeft) })
</script>
