<template>
  <UiProgress v-if="ratio" :value="ratio" :label="`Avancement de ${title}`" :text="remaining || undefined" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { MediaKey } from '@/contracts'
import { formatRemaining } from '@/domain/duration'
import { useHistoryStore } from '@/stores/history'
import { UiProgress } from '@/ui'

const props = defineProps<{
  /** Key of a film or an episode. Nothing shows unless it was left halfway. */
  mediaKey: MediaKey
  title: string
}>()

const history = useHistoryStore()
const mark = computed(() => history.mark(props.mediaKey))
const ratio = computed(() => {
  const { value } = mark
  return value && !value.finished && value.duration > 0 && history.resumePosition(props.mediaKey) > 0
    ? value.position / value.duration
    : 0
})
const remaining = computed(() => (mark.value ? formatRemaining(mark.value.position, mark.value.duration) : ''))
</script>
