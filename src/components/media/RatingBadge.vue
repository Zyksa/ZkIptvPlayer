<template>
  <UiBadge v-if="text" :tone="tone">
    <Star fill="currentColor" aria-hidden="true" />
    <span class="sr-only">Note</span> {{ text }} <span class="sr-only">sur 10</span>
  </UiBadge>
</template>

<script setup lang="ts">
// Rating given by the provider. Shows nothing when there is none.
import { computed } from 'vue'
import { Star } from 'lucide-vue-next'
import { UiBadge } from '@/ui'

const props = withDefaults(defineProps<{
  /** Out of 10. */
  rating?: number
  /** overlay: on a poster. */
  tone?: 'neutral' | 'overlay'
}>(), { tone: 'neutral' })

const format = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const text = computed(() => {
  const { rating } = props
  return rating !== undefined && rating >= 0.05 && rating <= 10 ? format.format(rating) : ''
})
</script>
