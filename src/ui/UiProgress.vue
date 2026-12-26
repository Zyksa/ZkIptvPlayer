<template>
  <span
    class="ui-progress"
    role="progressbar"
    :data-size="size"
    :data-indeterminate="ratio === null ? '' : undefined"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="ratio === null ? undefined : Math.round(ratio * 100)"
    :aria-valuetext="text"
  >
    <span class="ui-progress-fill" :style="ratio === null ? undefined : { transform: `scaleX(${ratio})` }" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  /** From 0 to 1. Left out, null or not a number: duration unknown. */
  value?: number | null
  /** What is progressing: "Avancement de Nosferatu". */
  label: string
  /** Read instead of the percentage: "Reste 42 min". */
  text?: string
  size?: 'sm' | 'md'
}>(), { size: 'sm' })

const ratio = computed(() =>
  typeof props.value === 'number' && Number.isFinite(props.value) ? Math.min(1, Math.max(0, props.value)) : null)
</script>
