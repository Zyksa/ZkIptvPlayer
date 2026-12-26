<template>
  <div class="screen detail">
    <UiState v-if="isUnknown" kind="empty" title="Ce film n'est pas dans votre catalogue" message="Votre fournisseur l'a peut-être retiré.">
      <template #icon><h1 class="sr-only">Film introuvable</h1></template>
      <template #actions><UiButton :to="sectionRoute('movie')">Voir tous les films</UiButton></template>
    </UiState>

    <UiState v-else-if="isUnreachable" kind="error" title="Impossible de charger ce film" :message="error ? errorMessage(error) : undefined" :retrying="isRetrying" @retry="retry">
      <template #icon><h1 class="sr-only">Film</h1></template>
    </UiState>

    <article v-else class="movie">
      <span class="detail-poster"><SafeImage v-if="media" :src="poster" :title="media.title" :width="336" eager /></span>
      <div class="detail-heading">
        <h1 v-if="media" class="detail-title" :title="media.title">{{ media.title }}</h1>
        <h1 v-else class="detail-title"><span class="sr-only">Chargement du film</span><UiSkeleton class="detail-title-wait" /></h1>
        <MediaFacts :title="media?.title" :year="item?.year ?? detail?.year" :duration-sec="detail?.durationSec" :genre="detail?.genre" :rating="item?.rating ?? detail?.rating" :media-key="media?.key" />
      </div>

      <div class="detail-watch">
        <UnavailableNote v-if="isMissing" />
        <div v-if="media" class="detail-actions">
          <template v-if="!isMissing">
            <UiButton class="detail-actions-main" variant="primary" size="lg" :loading="isOpening(media)" @click="play(media)">
              <template #icon><Play fill="currentColor" aria-hidden="true" /></template>
              {{ isOpening(media) ? 'Ouverture…' : startAt > 0 ? `Reprendre ${formatResumePoint(startAt)}` : 'Lire' }}
            </UiButton>
            <UiButton v-if="startAt > 0" size="lg" :disabled="isOpening(media)" @click="play(media, { startAt: 0 })">
              <template #icon><RotateCcw aria-hidden="true" /></template>
              Depuis le début
            </UiButton>
          </template>
          <FavoriteButton :item="media" variant="solid" size="lg" />
          <FolderButton :item="media" variant="solid" size="lg" />
        </div>
        <div v-if="media && remaining" class="detail-watch-text">
          <WatchProgress :media-key="media.key" :title="media.title" />
          <span>{{ remaining }}</span>
        </div>
      </div>

      <MediaSummary
        v-if="!isMissing"
        :detail="detail"
        :is-loading="isLoading"
        :failed="error ? 'Impossible de charger le résumé' : undefined"
        :retrying="isRetrying"
        @retry="retry"
      />
    </article>
  </div>
</template>

<script setup lang="ts">
// Page of a film. Its title, poster and button are there at once, the summary follows.
import '@/components/details/details.css'
import { computed } from 'vue'
import { Play, RotateCcw } from 'lucide-vue-next'
import MediaFacts from '@/components/details/MediaFacts.vue'
import MediaSummary from '@/components/details/MediaSummary.vue'
import UnavailableNote from '@/components/details/UnavailableNote.vue'
import { FavoriteButton, FolderButton, SafeImage, WatchProgress, usePlay } from '@/components/media'
import { formatResumePoint } from '@/composables/series-target'
import { useMediaDetail } from '@/composables/useMediaDetail'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { formatRemaining } from '@/domain/duration'
import { errorMessage } from '@/domain/messages'
import { sectionRoute } from '@/router/links'
import { useHistoryStore } from '@/stores/history'
import { UiButton, UiSkeleton, UiState } from '@/ui'

const props = defineProps<{ id: string }>()

const history = useHistoryStore()
const { play, isOpening } = usePlay()
const { item, media, isMissing, isUnreachable, detail, error, isLoading, isRetrying, retry } = useMediaDetail('movie', () => props.id)

const isUnknown = computed(() => isMissing.value && !media.value)
/** The one of the list first: it is already on screen when the other one arrives. */
const poster = computed(() => media.value?.poster ?? detail.value?.poster)
const startAt = computed(() => (media.value ? history.resumePosition(media.value.key) : 0))
const remaining = computed(() => {
  const mark = media.value && startAt.value > 0 ? history.mark(media.value.key) : undefined
  return mark ? formatRemaining(mark.position, mark.duration) : ''
})

usePageTitle(() => media.value?.title)
useScrollMemory(() => `films/${props.id}`)
</script>
