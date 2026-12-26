<template>
  <div class="poster-card">
    <RouterLink :to="to" class="poster-card-link" :title="text.title" :tabindex="tabindex" :aria-describedby="notesId">
      <span class="poster-card-art"><SafeImage :src="item.poster" :title="text.title" :width="width" /></span>
      <span class="media-title media-title-two">{{ text.title }}</span>
    </RouterLink>
    <!-- Over the poster but beside the link: buttons cannot be nested in it. -->
    <div class="poster-card-over">
      <div :id="notesId" class="poster-card-notes">
        <UiBadge v-if="text.episode" tone="overlay">{{ text.episode }}</UiBadge>
        <RatingBadge :rating="rating" tone="overlay" />
        <WatchBadge :media-key="media.key" tone="overlay" />
        <WatchProgress class="poster-card-progress" :media-key="media.key" :title="text.title" />
      </div>
      <div class="media-actions poster-card-actions">
        <FavoriteButton :item="media" variant="overlay" />
        <FolderButton :item="media" variant="overlay" />
        <PlayButton :item="media" variant="overlay" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// Film or series in a grid. The poster opens its page, the Play button starts it.
import './media.css'
import { computed, useId } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { UiBadge } from '@/ui'
import FavoriteButton from './FavoriteButton.vue'
import FolderButton from './FolderButton.vue'
import PlayButton from './PlayButton.vue'
import RatingBadge from './RatingBadge.vue'
import SafeImage from './SafeImage.vue'
import WatchBadge from './WatchBadge.vue'
import WatchProgress from './WatchProgress.vue'
import { asSavedMedia, describe, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'

const props = withDefaults(defineProps<{
  item: MediaSource
  /** Page of the film or of the series. */
  to: RouteLocationRaw
  /** Widest display in CSS pixels, to choose the size of the picture. */
  width?: number
}>(), { width: 190 })

const notesId = useId()
const tabindex = useItemTabindex()
const media = computed(() => asSavedMedia(props.item))
const text = computed(() => describe(media.value))
const rating = computed(() => ('rating' in props.item ? props.item.rating : undefined))
</script>
