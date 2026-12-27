<template>
  <div class="screen detail">
    <UiState v-if="isUnknown" kind="empty" title="Cette série n'est pas dans votre catalogue" message="Votre fournisseur l'a peut-être retirée.">
      <template #icon><h1 class="sr-only">Série introuvable</h1></template>
      <template #actions><UiButton :to="sectionRoute('series')">Voir toutes les séries</UiButton></template>
    </UiState>

    <UiState v-else-if="isUnreachable" kind="error" title="Impossible de charger cette série" :message="error ? errorMessage(error) : undefined" :retrying="isRetrying" @retry="retry">
      <template #icon><h1 class="sr-only">Série</h1></template>
    </UiState>

    <article v-else class="series detail-grid">
      <div ref="side" class="detail-side">
        <span class="detail-poster"><SafeImage v-if="media" :src="poster" :title="media.title" :width="240" eager /></span>
        <div class="detail-heading">
          <h1 v-if="media" class="detail-title" :title="media.title">{{ media.title }}</h1>
          <h1 v-else class="detail-title"><span class="sr-only">Chargement de la série</span><UiSkeleton class="detail-title-wait" /></h1>
          <MediaFacts :title="media?.title" :year="item?.year ?? detail?.year" :genre="detail?.genre" :rating="item?.rating ?? detail?.rating" />
        </div>

        <div class="detail-watch">
          <UnavailableNote v-if="isMissing" />
          <div v-if="media" class="detail-actions">
            <UiButton
              v-if="!isMissing && (target || isLoading)"
              class="detail-actions-main"
              variant="primary"
              size="lg"
              :loading="!target || isOpening(target.episode)"
              :aria-describedby="target ? targetId : undefined"
              @click="start()"
            >
              <template #icon><Play fill="currentColor" aria-hidden="true" /></template>
              {{ !target ? 'Lire' : isOpening(target.episode) ? 'Ouverture…' : targetLabel(target) }}
            </UiButton>
            <FavoriteButton :item="media" variant="solid" size="lg" />
            <FolderButton :item="media" variant="solid" size="lg" />
            <UiIconButton v-if="target && target.startAt > 0" label="Reprendre cet épisode depuis le début" variant="solid" size="lg" @click="start(0)">
              <RotateCcw aria-hidden="true" />
            </UiIconButton>
          </div>
          <div v-if="!isMissing" :id="targetId" class="detail-watch-text">
            <template v-if="target">
              <span v-if="targetTitle" class="media-title media-title-two">{{ targetTitle }}</span>
              <UiProgress v-if="targetRatio" :value="targetRatio" :label="`Avancement de ${target.episode.title}`" :text="targetNote" />
              <span v-if="targetNote">{{ targetNote }}</span>
            </template>
          </div>
        </div>
      </div>

      <div v-if="!isMissing" class="series-main">
        <MediaSummary v-if="!error" short :detail="detail" :is-loading="isLoading" />
        <UiState
          v-if="error"
          kind="error"
          title="Impossible de charger les épisodes"
          :message="errorMessage(error)"
          :retrying="isRetrying"
          @retry="retry"
        />
        <UiState
          v-else-if="detail && seasons.length === 0"
          kind="empty"
          title="Aucun épisode disponible"
          message="Votre fournisseur n'en propose pas encore pour cette série."
          :retrying="isRetrying"
          @retry="retry"
        />
        <template v-else>
          <div class="series-bar">
            <template v-if="shown">
              <UiTabs label="Saisons" :tabs="tabs" :model-value="String(shown.number)" @update:model-value="chooseSeason" />
              <UiMenu v-if="seasons.length > MANY_SEASONS" label="Toutes les saisons" align="end" :items="seasonMenu" @select="chooseSeason">
                <template #trigger="{ props: trigger }">
                  <UiIconButton v-bind="trigger" label="Toutes les saisons"><ListFilter aria-hidden="true" /></UiIconButton>
                </template>
              </UiMenu>
            </template>
            <UiSkeleton v-else class="h-8 w-28" />
          </div>
          <VirtualCollection
            ref="list"
            v-slot="{ item: episode }"
            class="series-episodes"
            :items="shown?.episodes ?? []"
            :item-key="(episode) => episode.id"
            :label="shown ? `Épisodes, ${nameOf(shown)}` : 'Épisodes'"
            :sizing="MEDIA_LIST"
            :loading="isLoading"
          >
            <div
              class="series-episode"
              :data-current="episode.id === target?.episode.id ? '' : undefined"
              :data-asked="episode.id === asked ? '' : undefined"
            >
              <EpisodeRow :episode="episode" :series="media ?? { id, title: '' }" :is-last="episode.id === lastSeen?.id" />
            </div>
          </VirtualCollection>
        </template>
      </div>
    </article>
  </div>
</template>

<script setup lang="ts">
// Page of a series. Whatever led here, it opens on the episode to watch now, and one click starts it.
import '@/components/details/details.css'
import '@/components/media/media.css'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ListFilter, Play, RotateCcw } from 'lucide-vue-next'
import MediaFacts from '@/components/details/MediaFacts.vue'
import MediaSummary from '@/components/details/MediaSummary.vue'
import UnavailableNote from '@/components/details/UnavailableNote.vue'
import { EpisodeRow, FavoriteButton, FolderButton, MEDIA_LIST, SafeImage, VirtualCollection, usePlay } from '@/components/media'
import { openVisit } from '@/composables/screen-visit'
import { findEpisode, seriesTarget, targetLabel } from '@/composables/series-target'
import { useMediaDetail } from '@/composables/useMediaDetail'
import { usePageTitle } from '@/composables/usePageTitle'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { SeriesDetail } from '@/contracts'
import { formatDuration, formatRemaining } from '@/domain/duration'
import { mediaKey } from '@/domain/ids'
import { errorMessage } from '@/domain/messages'
import { detailRoute, sectionRoute } from '@/router/links'
import { useHistoryStore } from '@/stores/history'
import { UiButton, UiIconButton, UiMenu, UiProgress, UiSkeleton, UiState, UiTabs, type MenuItem } from '@/ui'

type Season = SeriesDetail['seasons'][number]

const props = defineProps<{
  id: string
  /** From `?saison=`: chosen by the user, or season of the episode that led here. */
  season?: number
}>()

/** Beyond that the tabs scroll sideways, which a mouse does badly. */
const MANY_SEASONS = 6
const MAX_NAME = 32

const router = useRouter()
const history = useHistoryStore()
const { play, isOpening } = usePlay()
const { item, media, isMissing, isUnreachable, detail, error, isLoading, isRetrying, retry } = useMediaDetail('series', () => props.id)

const visit = openVisit()
const targetId = useId()
const side = useTemplateRef('side')
const list = useTemplateRef<{ reveal(index: number): void }>('list')

const isUnknown = computed(() => isMissing.value && !media.value)
const poster = computed(() => media.value?.poster ?? detail.value?.poster)
const seasons = computed(() => detail.value?.seasons.filter(({ episodes }) => episodes.length > 0) ?? [])

// ---------------------------------------------------------------- what to watch now

const last = computed(() => history.lastEpisode(props.id))
const target = computed(() => seriesTarget(
  media.value ?? { id: props.id, title: last.value?.seriesTitle ?? '' },
  detail.value ? seasons.value : null,
  { last: last.value, isLastFinished: history.isLastEpisodeFinished(props.id), mark: history.mark, resumePosition: history.resumePosition },
))
const allEpisodes = computed(() => seasons.value.flatMap(({ episodes }) => episodes))
/** Once finished, the history already gives the next one, which was not started, even if it was seen long ago. */
const lastSeen = computed(() => {
  const entry = history.entries.find(({ key }) => key === mediaKey('series', props.id))
  return last.value && entry && (entry.finished || entry.position > 0) ? findEpisode(allEpisodes.value, last.value) : undefined
})

/** "Épisode 5" would only repeat the button. */
const targetTitle = computed(() => {
  const title = target.value?.episode.title ?? ''
  return /^épisode \d+$/i.test(title) ? '' : title
})
const targetMark = computed(() => (target.value && target.value.startAt > 0 ? history.mark(target.value.episode.key) : undefined))
const targetRatio = computed(() => (targetMark.value && targetMark.value.duration > 0 ? targetMark.value.position / targetMark.value.duration : 0))
const targetNote = computed(() => {
  if (!target.value) return undefined
  if (target.value.isOver) return 'Vous avez vu le dernier épisode.'
  if (targetMark.value) return formatRemaining(targetMark.value.position, targetMark.value.duration) || undefined
  return formatDuration(findEpisode(allEpisodes.value, target.value.episode)?.durationSec) || undefined
})

function start(startAt = target.value?.startAt) {
  if (target.value) void play(target.value.episode, { startAt })
}

// ---------------------------------------------------------------- seasons

/** The last episode was in the chosen season, and playback went on into the next one: the page follows. */
const hasMovedOn = ref(false)
const seasonOf = (number: number | undefined) => seasons.value.find((season) => season.number === number)
const shown = computed<Season | undefined>(() =>
  (hasMovedOn.value ? undefined : seasonOf(props.season)) ?? seasonOf(target.value?.episode.season) ?? seasons.value[0])

function nameOf({ number, name }: Season): string {
  const text = name || `Saison ${number}`
  return text.length > MAX_NAME ? `${text.slice(0, MAX_NAME - 1).trimEnd()}…` : text
}
const tabs = computed(() => seasons.value.map((season) => ({ id: String(season.number), label: nameOf(season) })))
const seasonMenu = computed<MenuItem[]>(() => seasons.value.map((season) => ({
  id: String(season.number), label: nameOf(season), kind: 'radio', checked: season === shown.value,
  hint: `${season.episodes.length} épisode${season.episodes.length > 1 ? 's' : ''}`,
})))

function chooseSeason(number: string) {
  hasMovedOn.value = false
  void router.replace(detailRoute({ kind: 'series', id: props.id, season: Number(number) }))
}

watch(() => target.value?.episode.season, (next, previous) => {
  if (next === undefined || previous === undefined || props.season !== previous) return
  hasMovedOn.value = true
  // Behind the player of the desktop application, the address is not the one of this page.
  if (router.currentRoute.value.name === 'series-detail') void router.replace(detailRoute({ kind: 'series', id: props.id }))
})

// ---------------------------------------------------------------- showing the episode

/** Id of the episode whose favourite, or place in a folder, led here. */
const asked = ref((window.history.state as { episode?: string } | null)?.episode)
const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve) })

async function showEpisode() {
  const episodes = shown.value?.episodes ?? []
  const wanted = episodes.findIndex(({ id }) => id === asked.value)
  const index = wanted >= 0 ? wanted : episodes.findIndex(({ id }) => id === target.value?.episode.id)
  if (index < 0) return
  await nextTick()
  // In one column the top of the page already says which episode is next, with its button: scrolling would hide both.
  if (wanted < 0 && side.value && getComputedStyle(side.value).position !== 'sticky') return
  // The list measures itself on the next frame.
  await nextFrame()
  await nextFrame()
  // With the two that follow, when there is room.
  list.value?.reveal(Math.min(index + 2, episodes.length - 1))
  list.value?.reveal(index)
}

watch(() => shown.value?.number, (number, previous) => {
  if (number === undefined) return
  // "Précédent" gives the page back as it was left.
  if (previous !== undefined || !visit.isReturn) void showEpisode()
}, { immediate: true, flush: 'post' })

// VLC is in front and went on to the next episode: the page is ready when the user comes back to it.
watch(() => target.value?.episode.key, () => {
  if (!document.hasFocus()) void showEpisode()
}, { flush: 'post' })

usePageTitle(() => media.value?.title)
useScrollMemory(() => `series/${props.id}?saison=${props.season ?? ''}&visite=${visit.id}`)
</script>
