<template>
  <div class="media-row poster-row" :data-mixed="showKind ? '' : undefined">
    <span class="media-row-poster"><SafeImage :src="item.poster" :title="text.title" :width="36" /></span>
    <span class="media-row-text">
      <RouterLink :to="to" class="media-main" :title="text.title" :tabindex="tabindex" :aria-describedby="notesId">
        <span class="media-title" :class="hasNotes ? 'media-title-one' : 'media-title-two'">{{ text.title }}</span>
      </RouterLink>
      <span v-if="hasNotes" :id="notesId" class="media-row-notes">
        <span v-if="showKind">{{ KIND_LABEL[media.kind] }}</span>
        <span v-if="text.episode">{{ text.episode }}</span>
        <span v-if="text.episodeTitle" class="media-title media-title-one">{{ text.episodeTitle }}</span>
        <span v-if="year">{{ year }}</span>
        <RatingBadge :rating="rating" />
        <WatchBadge :media-key="media.key" />
        <WatchProgress class="media-row-progress" :media-key="media.key" :title="text.title" />
        <span v-if="remaining" class="media-row-remaining">{{ remaining }}</span>
      </span>
    </span>
    <div class="media-actions">
      <FavoriteButton :item="media" />
      <FolderButton class="poster-row-folder" :item="media" />
      <PlayButton :item="media" />
      <slot name="actions" :tabindex="tabindex" />
    </div>
  </div>
</template>

<script setup lang="ts">
// Film, series or episode in a list. The row opens its page, the Play button starts it.
import './media.css'
import { computed, useId } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'
import { formatRemaining } from '@/domain/duration'
import { useHistoryStore } from '@/stores/history'
import FavoriteButton from './FavoriteButton.vue'
import FolderButton from './FolderButton.vue'
import PlayButton from './PlayButton.vue'
import RatingBadge from './RatingBadge.vue'
import SafeImage from './SafeImage.vue'
import WatchBadge from './WatchBadge.vue'
import WatchProgress from './WatchProgress.vue'
import { KIND_LABEL, asSavedMedia, describe, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'

const props = defineProps<{
  item: MediaSource
  /** Page of the film or of the series. */
  to: RouteLocationRaw
  /** Writes "Film" or "Série", in a list that mixes both. */
  showKind?: boolean
  /** Writes "Reste 35 min" next to the progress bar. */
  showRemaining?: boolean
}>()
defineSlots<{
  /** More buttons on the right, such as "Retirer du dossier". Give them this `tabindex`. */
  actions?(props: { tabindex: number | undefined }): unknown
}>()

const history = useHistoryStore()
const notesId = useId()
const tabindex = useItemTabindex()
const media = computed(() => asSavedMedia(props.item))
const text = computed(() => describe(media.value))
const year = computed(() => ('year' in props.item ? props.item.year : undefined))
const rating = computed(() => ('rating' in props.item ? props.item.rating : undefined))
const remaining = computed(() => {
  const mark = props.showRemaining && history.resumePosition(media.value.key) > 0 ? history.mark(media.value.key) : undefined
  return mark ? formatRemaining(mark.position, mark.duration) : ''
})
/** Without any note, a long title takes both lines. */
const hasNotes = computed(() => !!(
  props.showKind || text.value.episode || text.value.episodeTitle || year.value || rating.value || history.mark(media.value.key)))
</script>
