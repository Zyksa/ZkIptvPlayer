<template>
  <UiIconButton
    label="Ajouter à un dossier"
    :variant="variant"
    :size="size"
    :tabindex="tabindex"
    aria-haspopup="dialog"
    @click="picker.open(media)"
  >
    <component :is="isFiled ? FolderCheck : FolderPlus" aria-hidden="true" />
  </UiIconButton>
</template>

<script setup lang="ts">
// Opens the dialog shown by GlobalDialogs. The tick on the icon means: already in one of your folders.
import { computed } from 'vue'
import { FolderCheck, FolderPlus } from 'lucide-vue-next'
import { useFolderPicker } from '@/composables/useFolderPicker'
import { useLibraryStore } from '@/stores/library'
import { UiIconButton } from '@/ui'
import { asSavedMedia, type MediaSource } from './describe'
import { useItemTabindex } from './item-focus'

const props = withDefaults(defineProps<{
  item: MediaSource
  /** overlay: on a poster. */
  variant?: 'quiet' | 'solid' | 'overlay'
  size?: 'md' | 'lg'
}>(), { variant: 'quiet', size: 'md' })

const library = useLibraryStore()
const picker = useFolderPicker()
const tabindex = useItemTabindex()

const media = computed(() => asSavedMedia(props.item))
const isFiled = computed(() => library.folders.some((folder) => library.isInFolder(folder.id, media.value.key)))
</script>
