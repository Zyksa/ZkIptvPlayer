<template>
  <UiBadge v-if="mark?.finished" :tone="tone"><Check aria-hidden="true" />Vu</UiBadge>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Check } from 'lucide-vue-next'
import type { MediaKey } from '@/contracts'
import { useHistoryStore } from '@/stores/history'
import { UiBadge } from '@/ui'

const props = withDefaults(defineProps<{
  /** Key of a film or an episode. Nothing shows until it was seen to the end. */
  mediaKey: MediaKey
  /** overlay: on a poster. */
  tone?: 'neutral' | 'overlay'
}>(), { tone: 'neutral' })

const history = useHistoryStore()
const mark = computed(() => history.mark(props.mediaKey))
</script>
