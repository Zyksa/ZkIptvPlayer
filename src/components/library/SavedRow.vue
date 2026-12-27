<template>
  <div v-if="isMissing(media)" class="media-row saved-row" :data-extra="$slots.actions ? 'poster' : undefined">
    <span :class="media.kind === 'live' ? 'media-row-logo' : 'media-row-poster'">
      <SafeImage :src="media.poster" :title="text.title" :width="56" :fit="media.kind === 'live' ? 'contain' : 'cover'" />
    </span>
    <span class="media-row-text">
      <span class="media-title media-title-one media-row-gone-title" :title="text.title">{{ name }}</span>
      <span class="media-row-gone"><span class="media-row-gone-lead">Ce contenu </span>n'est plus proposé par votre fournisseur</span>
    </span>
    <div class="media-actions">
      <FavoriteButton v-if="library.isFavorite(media.key)" :item="media" />
      <slot name="actions" :tabindex="tabindex" />
    </div>
  </div>
  <ChannelRow v-else-if="media.kind === 'live'" class="saved-row" :data-extra="$slots.actions ? 'channel' : undefined" :item="itemOf(media) ?? media" :siblings="siblings">
    <template #actions="actions"><slot name="actions" v-bind="actions" /></template>
  </ChannelRow>
  <PosterRow v-else class="saved-row" :data-extra="$slots.actions ? 'poster' : undefined" :item="item" :to="to ?? savedRoute(media)" :show-kind="media.kind !== 'episode'" show-remaining>
    <template #actions="actions"><slot name="actions" v-bind="actions" /></template>
  </PosterRow>
</template>

<script setup lang="ts">
// Content of any kind kept by the user, still offered by the provider or not.
import './library.css'
import '@/components/media/media.css'
import { computed } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ChannelRow, FavoriteButton, PosterRow, SafeImage, useItemTabindex } from '@/components/media'
import { describe } from '@/components/media/describe'
import type { CatalogItem, SavedMedia } from '@/contracts'
import { useLibraryStore } from '@/stores/library'
import { savedRoute, useAvailability } from './use-availability'

const props = defineProps<{
  media: SavedMedia
  /** Channels of the list on screen. */
  siblings?: readonly CatalogItem[]
  /** By default the page of the content. */
  to?: RouteLocationRaw
}>()
defineSlots<{
  /** More buttons on the right. Give them this `tabindex`. */
  actions?(props: { tabindex: number | undefined }): unknown
}>()

const library = useLibraryStore()
const { itemOf, isMissing } = useAvailability()
const tabindex = useItemTabindex()

/** Without the rating and the year: what is here was already chosen, and a phone needs the room. */
const item = computed<CatalogItem | SavedMedia>(() => {
  const known = props.media.kind === 'episode' ? undefined : itemOf(props.media)
  return known ? { ...known, rating: undefined, year: undefined } : props.media
})
const text = computed(() => describe(props.media))
const name = computed(() => [text.value.title, text.value.episode].filter(Boolean).join(', '))
</script>
