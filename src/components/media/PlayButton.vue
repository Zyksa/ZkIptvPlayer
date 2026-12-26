<template>
  <!-- `disabled` would throw the keyboard focus out of the list while the video opens. -->
  <UiIconButton
    class="media-play"
    :label="label"
    :variant="variant"
    :tabindex="tabindex"
    :aria-disabled="isOpening || undefined"
    @click="play(media)"
  >
    <span v-if="isOpening" class="ui-spinner" aria-hidden="true" />
    <Play v-else fill="currentColor" aria-hidden="true" />
  </UiIconButton>
</template>

<script setup lang="ts">
// Starts a film, an episode, or a series where it was left. Channels start from their own card.
import { computed } from 'vue'
import { Play } from 'lucide-vue-next'
import { useHistoryStore } from '@/stores/history'
import { UiIconButton } from '@/ui'
import { asSavedMedia, describe, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'
import { usePlay } from './use-play'

const props = withDefaults(defineProps<{
  item: MediaSource
  /** overlay: on a poster. */
  variant?: 'quiet' | 'overlay'
}>(), { variant: 'quiet' })

const history = useHistoryStore()
const { play, isOpening: isMediaOpening } = usePlay()
const tabindex = useItemTabindex()

const media = computed(() => asSavedMedia(props.item))
const isOpening = computed(() => isMediaOpening(media.value))
const label = computed(() => {
  if (isOpening.value) return 'Ouverture en cours'
  const target = media.value.kind === 'series' ? history.lastEpisode(media.value.id) : media.value
  if (!target || history.resumePosition(target.key) === 0) {
    const episode = target?.kind === 'episode' && media.value.kind === 'series' ? describe(target).episode : undefined
    return episode ? `Lire ${episode}` : 'Lire'
  }
  const { episode } = describe(target)
  return episode && media.value.kind === 'series' ? `Reprendre ${episode}` : 'Reprendre'
})
</script>
