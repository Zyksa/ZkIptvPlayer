<template>
  <div class="media-summary" :data-short="short ? '' : undefined" :aria-busy="isLoading || undefined">
    <UiSkeleton v-if="isLoading" shape="text" class="media-summary-wait" />
    <UiState
      v-else-if="failed"
      kind="error"
      compact
      :title="failed"
      :retrying="retrying"
      @retry="emit('retry')"
    />
    <template v-else-if="detail">
      <p :id="plotId" class="media-summary-plot" :class="{ 'media-summary-cut': isCut }">{{ detail.plot || 'Aucun résumé disponible.' }}</p>
      <dl v-if="facts.length > 0 && !isCut" class="media-summary-facts">
        <div v-for="fact in facts" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.text }}</dd></div>
      </dl>
      <UiButton v-if="canOpen" variant="quiet" class="media-summary-toggle" :aria-expanded="isOpen" @click="isOpen = !isOpen">
        <template #icon><component :is="isOpen ? ChevronUp : ChevronDown" aria-hidden="true" /></template>
        {{ isOpen ? 'Moins de détails' : 'Plus de détails' }}
      </UiButton>
    </template>
  </div>
</template>

<script setup lang="ts">
// Plot and credits. Takes its room from the start, so that what follows does not move when they arrive.
import './details.css'
import { computed, ref, useId } from 'vue'
import { ChevronDown, ChevronUp } from 'lucide-vue-next'
import type { MovieDetail, SeriesDetail } from '@/contracts'
import { UiButton, UiSkeleton, UiState } from '@/ui'

const props = defineProps<{
  detail: MovieDetail | SeriesDetail | null
  isLoading: boolean
  /** What could not be loaded: "Impossible de charger le résumé". */
  failed?: string
  retrying?: boolean
  /** Three lines, then a button: something more useful follows. */
  short?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()

/** About three lines of the narrowest column. */
const SHORT_PLOT = 200
const CODECS: Record<string, string> = {
  h264: 'H.264', hevc: 'HEVC (H.265)', h265: 'HEVC (H.265)', av1: 'AV1', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', vp9: 'VP9',
  aac: 'AAC', mp3: 'MP3', ac3: 'Dolby Digital', eac3: 'Dolby Digital Plus', truehd: 'Dolby TrueHD', dts: 'DTS', flac: 'FLAC', opus: 'Opus',
}
const codecName = (codec: string) => CODECS[codec.toLowerCase()] ?? codec.toUpperCase()
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

const plotId = useId()
const isOpen = ref(false)

/** Providers mostly send "2019-03-08". Anything else is shown as it came. */
function dateText(text: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text) : null
  return date && !Number.isNaN(date.getTime()) ? dateFormat.format(date) : text
}

const facts = computed(() => {
  const { detail } = props
  if (!detail) return []
  const movie = detail as MovieDetail
  return [
    { label: 'Réalisation', text: detail.director },
    { label: 'Distribution', text: detail.cast },
    { label: 'Sortie', text: detail.releaseDate && dateText(detail.releaseDate) },
    { label: 'Image', text: movie.videoCodec && codecName(movie.videoCodec) },
    { label: 'Son', text: movie.audioCodec && codecName(movie.audioCodec) },
    { label: 'Format', text: movie.ext?.toUpperCase() },
  ].filter((fact) => fact.text)
})
const canOpen = computed(() => props.short && (facts.value.length > 0 || (props.detail?.plot?.length ?? 0) > SHORT_PLOT))
const isCut = computed(() => canOpen.value && !isOpen.value)
</script>
