<template>
  <div class="resume-card">
    <span class="resume-card-art">
      <SafeImage :src="entry.media.poster" :title="text.title" :width="72" />
      <span class="resume-card-play" :data-opening="isOpening ? '' : undefined" aria-hidden="true">
        <span v-if="isOpening" class="ui-spinner" />
        <Play v-else fill="currentColor" />
      </span>
    </span>
    <span class="resume-card-text">
      <button
        :id="titleId"
        type="button"
        class="media-main"
        :title="text.title"
        :tabindex="tabindex"
        :aria-describedby="notesId"
        :aria-disabled="isOpening || undefined"
        @click="play(entry.media)"
      >
        <span class="media-title media-title-two">{{ text.title }}</span>
      </button>
      <span :id="notesId" class="resume-card-notes">
        <span v-if="text.episode">{{ text.episode }}</span>
        <span>{{ state }}</span>
      </span>
    </span>
    <UiProgress v-if="ratio" class="resume-card-progress" :value="ratio" :label="`Avancement de ${text.title}`" :text="remaining || undefined" />
    <UiMenu class="resume-card-menu" label="Autres actions" align="end" :items="menu" @select="choose">
      <template #trigger="{ props: trigger }">
        <UiIconButton v-bind="trigger" label="Autres actions" :tabindex="tabindex" :aria-describedby="titleId">
          <EllipsisVertical aria-hidden="true" />
        </UiIconButton>
      </template>
    </UiMenu>
  </div>
</template>

<script setup lang="ts">
// Film or series left halfway. A click resumes it.
import './media.css'
import { computed, useId } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { EllipsisVertical, FolderPlus, Heart, HeartOff, Info, Play, RotateCcw, X } from 'lucide-vue-next'
import type { HistoryEntry, SavedMedia } from '@/contracts'
import { useFolderPicker } from '@/composables/useFolderPicker'
import { formatRemaining } from '@/domain/duration'
import { mediaKey } from '@/domain/ids'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { UiIconButton, UiMenu, UiProgress, useToast, type MenuItem } from '@/ui'
import SafeImage from './SafeImage.vue'
import { describe, shortTitle } from './describe'
import { useItemTabindex } from './item-focus'
import { useFavoriteToggle } from './use-library-actions'
import { usePlay } from './use-play'

const props = defineProps<{
  entry: HistoryEntry
  /** Page of the film or of the series, for "Voir la fiche". */
  to: RouteLocationRaw
}>()

const router = useRouter()
const history = useHistoryStore()
const library = useLibraryStore()
const picker = useFolderPicker()
const toggleFavorite = useFavoriteToggle()
const toast = useToast()
const titleId = useId()
const notesId = useId()
const tabindex = useItemTabindex()
const { play, isOpening: isMediaOpening } = usePlay()

const text = computed(() => describe(props.entry.media))
const isOpening = computed(() => isMediaOpening(props.entry.media))
const ratio = computed(() => (props.entry.duration > 0 ? props.entry.position / props.entry.duration : 0))
const remaining = computed(() => (props.entry.position > 0 ? formatRemaining(props.entry.position, props.entry.duration) : ''))
const state = computed(() => {
  if (isOpening.value) return 'Ouverture…'
  return remaining.value || (props.entry.position > 0 ? 'À reprendre' : 'À voir')
})

/** The card stands for the whole series: that is what goes in the favourites or in a folder. */
const kept = computed<SavedMedia>(() => {
  const { media } = props.entry
  if (media.kind !== 'episode' || !media.seriesId) return media
  const { seriesId: id, seriesTitle, title, poster } = media
  return { key: mediaKey('series', id), kind: 'series', id, title: seriesTitle || title, ...(poster ? { poster } : {}) }
})
const isFavorite = computed(() => library.isFavorite(kept.value.key))

const menu = computed<MenuItem[]>(() => [
  ...(props.entry.position > 0 ? [{ id: 'restart', label: 'Depuis le début', icon: RotateCcw, disabled: isOpening.value }] : []),
  { id: 'page', label: 'Voir la fiche', icon: Info },
  { id: 'favorite', label: isFavorite.value ? 'Retirer des favoris' : 'Ajouter aux favoris', icon: isFavorite.value ? HeartOff : Heart },
  { id: 'folder', label: 'Ajouter à un dossier', icon: FolderPlus },
  { id: 'remove', label: 'Retirer de Reprendre', icon: X, separated: true },
])

function choose(id: string) {
  if (id === 'restart') void play(props.entry.media, { startAt: 0 })
  else if (id === 'page') void router.push(props.to)
  else if (id === 'favorite') toggleFavorite(kept.value)
  else if (id === 'folder') picker.open(kept.value)
  else toast.undo(`Retiré de Reprendre : ${shortTitle(props.entry.media)}`, history.remove(props.entry.key))
}
</script>
