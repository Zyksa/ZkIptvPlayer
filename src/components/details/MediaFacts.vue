<template>
  <p class="media-facts">
    <span v-if="isYearNew"><span class="sr-only">Année </span>{{ year }}</span>
    <span v-if="duration"><span class="sr-only">Durée </span>{{ duration }}</span>
    <span v-if="genre">{{ genre }}</span>
    <RatingBadge :rating="rating" />
    <WatchBadge v-if="mediaKey" :media-key="mediaKey" />
  </p>
</template>

<script setup lang="ts">
// Line under the title of a film or a series. Leaves out what the provider does not say.
import './details.css'
import { computed } from 'vue'
import { RatingBadge, WatchBadge } from '@/components/media'
import type { MediaKey } from '@/contracts'
import { formatDuration } from '@/domain/duration'

const props = defineProps<{
  year?: number
  durationSec?: number
  genre?: string
  rating?: number
  /** Adds "Vu". */
  mediaKey?: MediaKey
  /** Many providers already write the year in it. */
  title?: string
}>()

const isYearNew = computed(() => props.year !== undefined && !props.title?.includes(String(props.year)))
const duration = computed(() => formatDuration(props.durationSec))
</script>
