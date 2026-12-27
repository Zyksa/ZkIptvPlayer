<template>
  <UiIconButton
    label="Ajouter aux favoris"
    :title="isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'"
    :variant="variant"
    :size="size"
    :pressed="isFavorite"
    :tabindex="tabindex"
    @click="toggle(media)"
  >
    <Heart aria-hidden="true" :fill="isFavorite ? 'currentColor' : 'none'" />
  </UiIconButton>
</template>

<script setup lang="ts">
// The name stays the same and `aria-pressed` tells the state. The tooltip says what a click does now.
import { computed } from 'vue'
import { Heart } from 'lucide-vue-next'
import { useLibraryStore } from '@/stores/library'
import { UiIconButton } from '@/ui'
import { asSavedMedia, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'
import { useFavoriteToggle } from './use-library-actions'

const props = withDefaults(defineProps<{
  item: MediaSource
  /** overlay: on a poster. */
  variant?: 'quiet' | 'solid' | 'overlay'
  size?: 'md' | 'lg'
}>(), { variant: 'quiet', size: 'md' })

const library = useLibraryStore()
const toggle = useFavoriteToggle()
const tabindex = useItemTabindex()

const media = computed(() => asSavedMedia(props.item))
const isFavorite = computed(() => library.isFavorite(media.value.key))
</script>
