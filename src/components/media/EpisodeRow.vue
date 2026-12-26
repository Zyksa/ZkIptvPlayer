<template>
  <div class="media-row">
    <span class="episode-row-number" aria-hidden="true">
      <span v-if="isOpening" class="ui-spinner" />
      <template v-else><span class="episode-row-digits">{{ episode.number }}</span><Play fill="currentColor" /></template>
    </span>
    <span class="media-row-text">
      <button
        type="button"
        class="media-main"
        :title="media.title"
        :tabindex="tabindex"
        :aria-describedby="notesId"
        :aria-disabled="isOpening || undefined"
        @click="play(media)"
      >
        <span class="media-title" :class="hasNotes ? 'media-title-one' : 'media-title-two'"><span class="sr-only">{{ label }}, </span>{{ media.title }}</span>
      </button>
      <span :id="notesId" :class="hasNotes ? 'media-row-notes' : 'sr-only'">
        <template v-if="isOpening">Ouverture…</template>
        <template v-else>
          <UiBadge v-if="isLast" tone="mark">Dernier épisode lu</UiBadge>
          <WatchBadge :media-key="media.key" />
          <span v-if="remaining || duration">{{ remaining || duration }}</span>
          <WatchProgress class="media-row-progress" :media-key="media.key" :title="media.title" />
        </template>
      </span>
    </span>
    <div class="media-actions">
      <FavoriteButton :item="media" />
      <FolderButton :item="media" />
    </div>
  </div>
</template>

<script setup lang="ts">
// Episode in the page of its series. A click anywhere on the row starts it, or resumes it.
import './media.css'
import { computed, useId } from 'vue'
import { Play } from 'lucide-vue-next'
import type { CatalogEpisode, CatalogItem } from '@/contracts'
import { formatDuration, formatRemaining } from '@/domain/duration'
import { episodeLabel, episodeToSavedMedia } from '@/domain/media'
import { useHistoryStore } from '@/stores/history'
import { UiBadge } from '@/ui'
import FavoriteButton from './FavoriteButton.vue'
import FolderButton from './FolderButton.vue'
import WatchBadge from './WatchBadge.vue'
import WatchProgress from './WatchProgress.vue'
import { useItemTabindex } from './item-focus'
import { usePlay } from './use-play'

const props = defineProps<{
  episode: CatalogEpisode
  series: Pick<CatalogItem, 'id' | 'title' | 'poster'>
  /** Marks the row as "Dernier épisode lu". */
  isLast?: boolean
}>()

const history = useHistoryStore()
const notesId = useId()
const tabindex = useItemTabindex()
const { play, isOpening: isMediaOpening } = usePlay()

const media = computed(() => episodeToSavedMedia(props.series, props.episode))
const label = computed(() => episodeLabel(props.episode.season, props.episode.number))
const isOpening = computed(() => isMediaOpening(media.value))
const duration = computed(() => formatDuration(props.episode.durationSec))
const mark = computed(() => history.mark(media.value.key))
const remaining = computed(() =>
  mark.value && history.resumePosition(media.value.key) > 0 ? formatRemaining(mark.value.position, mark.value.duration) : '')
const hasNotes = computed(() => !!(props.isLast || duration.value || mark.value))
</script>
