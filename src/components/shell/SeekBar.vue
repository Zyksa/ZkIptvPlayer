<template>
  <input
    type="range"
    class="seekbar"
    min="0"
    :max="Math.floor(duration)"
    step="1"
    :value="shown"
    :style="{ '--ratio': duration > 0 ? shown / duration : 0 }"
    aria-label="Position dans la vidéo"
    :aria-valuetext="`${formatClock(shown)} sur ${formatClock(duration)}`"
    @input="dragged = Number(($event.target as HTMLInputElement).value)"
    @change="onChange"
    @pointerup="letGo"
    @pointercancel="dragged = null"
    @blur="dragged = null"
    @keydown="onKeydown"
  >
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { formatClock } from '@/domain/duration'

const props = defineProps<{
  /** Seconds. */
  position: number
  duration: number
  /** Seconds moved by an arrow key. */
  step: number
}>()
const emit = defineEmits<{ seek: [position: number] }>()

/** Where the handle is held. VLC only hears about it once it is let go. */
const dragged = ref<number | null>(null)
const shown = computed(() => dragged.value ?? Math.floor(props.position))

/** Brought back to where it started, the handle sends no `change`. When there is one, it comes right after. */
function letGo() {
  setTimeout(() => { dragged.value = null })
}

function onChange(event: Event) {
  dragged.value = null
  emit('seek', Number((event.target as HTMLInputElement).value))
}

function onKeydown(event: KeyboardEvent) {
  const move = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -6, PageUp: 6 }[event.key]
  if (move === undefined || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  emit('seek', Math.min(props.duration, Math.max(0, shown.value + move * props.step)))
}
</script>
