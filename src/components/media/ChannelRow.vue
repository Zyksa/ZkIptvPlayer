<template>
  <div ref="row" class="media-row">
    <span class="media-row-logo">
      <SafeImage :src="item.poster" :title="media.title" :width="56" fit="contain" />
      <span v-if="isOpening" class="media-opening"><span class="ui-spinner" aria-hidden="true" /></span>
    </span>
    <span v-if="number !== undefined" class="channel-row-number">{{ number }}</span>
    <span class="media-row-text">
      <button
        type="button"
        class="media-main"
        :title="media.title"
        :tabindex="tabindex"
        :aria-describedby="notesId"
        :aria-disabled="isOpening || undefined"
        @click="start"
      >
        <span class="media-title" :class="hasGuide ? 'media-title-one' : 'media-title-two'">{{ media.title }}</span>
      </button>
      <!-- Without a guide, the spinner on the logo is enough: the name does not move. -->
      <span :id="notesId" :class="hasGuide ? 'media-row-notes' : 'sr-only'">
        <template v-if="isOpening">Ouverture…</template>
        <UiSkeleton v-else-if="hasGuide && isLoading" class="channel-guide-wait" />
        <template v-else-if="now">
          <UiProgress class="channel-row-progress" :value="now.ratio" :label="`Avancement de ${now.title}`" :text="now.until" />
          <span class="media-title media-title-one"><span class="sr-only">En ce moment : </span>{{ now.title }}</span>
        </template>
      </span>
    </span>
    <span v-if="hasGuide" class="channel-row-next">
      <template v-if="next">
        <span class="channel-row-next-time">Ensuite, {{ next.at }}</span>
        <span class="media-title media-title-one">{{ next.title }}</span>
      </template>
    </span>
    <div class="media-actions">
      <FavoriteButton :item="media" />
      <FolderButton :item="media" />
      <slot name="actions" :tabindex="tabindex" />
    </div>
  </div>
</template>

<script setup lang="ts">
// Channel in a list. A click anywhere on the row starts it.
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
defineSlots<{
  /** More buttons on the right, such as "Retirer du dossier". Give them this `tabindex`. */
  actions?(props: { tabindex: number | undefined }): unknown
}>()

const notesId = useId()
const tabindex = useItemTabindex()
const { play, isOpening: isMediaOpening } = usePlay()

const media = computed(() => asSavedMedia(props.item))
const number = computed(() => ('number' in props.item ? props.item.number : undefined))
const isOpening = computed(() => isMediaOpening(media.value))
const { hasGuide, isLoading, now, next } = useGuide(useTemplateRef('row'), () => media.value)

const start = () => play(media.value, { siblings: props.siblings })
</script>
