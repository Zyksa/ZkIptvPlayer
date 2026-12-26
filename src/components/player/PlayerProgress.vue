<template>
  <SeekBar v-if="canSeek" :position="state.position" :duration="state.duration ?? 0" :step="step" @seek="player.seekTo" />
  <p class="player-time">
    <span class="sr-only">Position : </span>{{ formatClock(state.position) }}<template v-if="state.duration"> / {{ formatClock(state.duration) }}</template>
  </p>
</template>

<script setup lang="ts">
// The only component that reads the position: it changes four times a second, and nothing else has to be drawn again.
import { computed } from 'vue'
import SeekBar from '@/components/shell/SeekBar.vue'
import { formatClock } from '@/domain/duration'
import type { Player } from '@/player/usePlayer'

const props = defineProps<{ player: Player; step: number }>()

const { state } = props.player
const canSeek = computed(() => state.seekable && !!state.duration)
</script>
