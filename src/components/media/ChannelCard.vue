<template>
  <div ref="card" class="channel-card">
    <span class="channel-card-logo">
      <SafeImage :src="item.poster" :title="media.title" :width="200" fit="contain" />
      <span v-if="isOpening" class="media-opening"><span class="ui-spinner" aria-hidden="true" /></span>
      <UiProgress v-if="now" class="channel-card-progress" :value="now.ratio" :label="`Avancement de ${now.title}`" :text="now.until" />
    </span>
    <button
      type="button"
      class="media-main"
      :title="media.title"
      :tabindex="tabindex"
      :aria-describedby="notesId"
      :aria-disabled="isOpening || undefined"
      @click="start"
    >
      <span class="media-title media-title-two">{{ media.title }}</span>
    </button>
    <span :id="notesId" class="channel-card-guide">
      <span v-if="number !== undefined" class="channel-card-number"><span class="sr-only">Chaîne </span>{{ number }}</span>
      <template v-if="isOpening">Ouverture…</template>
      <UiSkeleton v-else-if="hasGuide && isLoading" class="channel-guide-wait" />
      <template v-else-if="now"><span class="sr-only">En ce moment : </span>{{ now.title }}</template>
    </span>
    <div class="media-actions channel-card-actions">
      <FavoriteButton :item="media" variant="overlay" />
      <FolderButton :item="media" variant="overlay" />
    </div>
  </div>
</template>

<script setup lang="ts">
// Channel in a grid or a rail. A click on the logo or the name starts it.
import './media.css'
import { computed, useId, useTemplateRef } from 'vue'
import type { CatalogItem } from '@/contracts'
import { UiProgress, UiSkeleton } from '@/ui'
import FavoriteButton from './FavoriteButton.vue'
import FolderButton from './FolderButton.vue'
import SafeImage from './SafeImage.vue'
import { asSavedMedia, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'
import { useGuide } from './use-guide'
import { usePlay } from './use-play'

const props = defineProps<{
  item: MediaSource
  /** List on screen, for "previous channel" and "next channel". */
  siblings?: readonly CatalogItem[]
}>()

const notesId = useId()
const tabindex = useItemTabindex()
const { play, isOpening: isMediaOpening } = usePlay()

const media = computed(() => asSavedMedia(props.item))
const number = computed(() => ('number' in props.item ? props.item.number : undefined))
const isOpening = computed(() => isMediaOpening(media.value))
const { hasGuide, isLoading, now } = useGuide(useTemplateRef('card'), () => media.value)

const start = () => play(media.value, { siblings: props.siblings })
</script>
