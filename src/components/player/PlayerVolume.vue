<template>
  <div class="player-volume">
    <UiIconButton :label="isSilent ? 'Remettre le son (M)' : 'Couper le son (M)'" @click="player.toggleMute">
      <component :is="icon" aria-hidden="true" />
    </UiIconButton>
    <input
      type="range"
      class="player-volume-slider"
      min="0"
      max="100"
      step="5"
      :value="percent"
      :style="{ '--ratio': percent / 100 }"
      aria-label="Volume"
      :aria-valuetext="`${percent} %`"
      @input="player.setVolume(Number(($event.target as HTMLInputElement).value) / 100)"
    >
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Volume1, Volume2, VolumeX } from 'lucide-vue-next'
import type { Player } from '@/player/usePlayer'
import { UiIconButton } from '@/ui'

const props = defineProps<{ player: Player }>()

const { state } = props.player
const isSilent = computed(() => state.muted || state.volume === 0)
const percent = computed(() => (state.muted ? 0 : Math.round(state.volume * 100)))
const icon = computed(() => (isSilent.value ? VolumeX : state.volume > 0.5 ? Volume2 : Volume1))
</script>
