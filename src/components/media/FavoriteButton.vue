<template>
  <UiIconButton
    label="Ajouter aux favoris"
    :variant="variant"
    :size="size"
    :pressed="isFavorite"
    :tabindex="tabindex"
    @click="toggle"
  >
    <Heart aria-hidden="true" :fill="isFavorite ? 'currentColor' : 'none'" />
  </UiIconButton>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Heart } from 'lucide-vue-next'
import { MAX_FAVORITES } from '@/storage'
import { useLibraryStore } from '@/stores/library'
import { UiIconButton, useToast } from '@/ui'
import { asSavedMedia, shortTitle, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'

const props = withDefaults(defineProps<{
  item: MediaSource
  /** overlay: on a poster. */
  variant?: 'quiet' | 'solid' | 'overlay'
  size?: 'md' | 'lg'
}>(), { variant: 'quiet', size: 'md' })

const library = useLibraryStore()
const toast = useToast()
const tabindex = useItemTabindex()

const media = computed(() => asSavedMedia(props.item))
const isFavorite = computed(() => library.isFavorite(media.value.key))

function toggle() {
  const result = library.toggleFavorite(media.value)
  if (result.ok) {
    toast.undo(`${result.favorite ? 'Ajouté aux favoris' : 'Retiré des favoris'} : ${shortTitle(media.value)}`, result.undo)
  } else {
    toast.show({
      tone: 'error',
      message: `Vous avez atteint la limite de ${MAX_FAVORITES.toLocaleString('fr-FR')} favoris. Retirez-en un pour ajouter celui-ci.`,
    })
  }
}
</script>
