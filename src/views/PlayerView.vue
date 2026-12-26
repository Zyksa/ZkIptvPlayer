<template>
  <div v-if="media" ref="root" class="player" :data-hidden="isShown ? undefined : ''" @pointermove="onPointerMove" @pointerdown="onPointerDown">
    <!-- The keyboard has its own shortcuts for what a click does here. -->
    <div class="player-surface" @click="onClick" @dblclick="onDoubleClick">
      <!-- Hidden until its first image: it would still show the last one of what was playing before. -->
      <video ref="video" class="player-video" :class="{ invisible: !state.started }" playsinline tabindex="-1" />
    </div>

    <div class="player-top player-bar">
      <UiIconButton label="Retour (Échap)" @click="player.close"><ArrowLeft aria-hidden="true" /></UiIconButton>
      <div class="player-heading">
        <h1 class="player-title" :class="{ 'sr-only': isOpening }" :title="text.title">{{ text.title }}</h1>
        <p v-if="!isOpening && subtitle" class="player-subtitle">{{ subtitle }}</p>
      </div>
      <FavoriteButton :item="favorite" />
    </div>

    <div class="player-stage">
      <PlayerFailureScreen
        v-if="state.failure"
        :failure="state.failure"
        :player="player"
        :can-zap="playback.canZap"
        :is-preparing="isPreparing"
        @next-channel="playback.zap(1)"
        @vlc="openInVlc"
        @prepare="openPlayerSetup"
      />
      <PlayerOpening v-else-if="isOpening" :key="media.key" :media="media" :state="state" :start-at="startAt" />
      <PlayerEnded
        v-else-if="isEpisodeOver && next"
        ref="ended"
        :next="next"
        :auto="preferences.values.autoPlayNext"
        :is-opening="playback.openingKey === next.key"
        @play="playback.playNext()"
        @replay="player.play"
        @leave="leaveToDetail"
      />
      <div v-else-if="state.soundOnly" class="player-card">
        <PlayerArt :media="media" />
        <p class="player-card-title">Son uniquement</p>
        <p class="player-card-note">{{ state.canTryAnother ? "L'image ne s'affiche pas de cette façon." : "Aucune image n'est envoyée." }}</p>
        <div v-if="state.canTryAnother" class="player-card-actions">
          <UiButton @click="player.tryAnother">Essayer autrement</UiButton>
          <UiButton :loading="player.isOpeningVlc.value" @click="openInVlc">Ouvrir dans VLC</UiButton>
        </div>
      </div>
      <p v-if="state.phase === 'buffering'" class="player-waiting" role="status">
        <span class="ui-spinner" aria-hidden="true" />Chargement…
      </p>
      <span v-if="answered" :key="answered.id" class="player-answer" aria-hidden="true">
        <component :is="answered.paused ? Pause : Play" fill="currentColor" />
      </span>
      <PlayerChannels v-if="isChannelsOpen && folder" :folder="folder" :current-id="media.id" @close="closeChannels" />
    </div>

    <PlayerControls
      :player="player"
      :step="preferences.values.seekStep"
      :can-zap="playback.canZap"
      :next="isEpisodeOver ? null : next"
      :has-channels="folder !== null"
      :is-channels-open="isChannelsOpen"
      @zap="playback.zap"
      @play-next="playback.playNext()"
      @toggle-channels="isChannelsOpen ? closeChannels() : (isChannelsOpen = true)"
      @vlc="openInVlc"
      @prepare="openPlayerSetup"
    />
  </div>
</template>

<script setup lang="ts">
// Player of the desktop application. Mounted by the shell as long as `playback.current` is set, below the title
// bar. Everything about playback is in `usePlayer`: this screen only shows it.
import '@/components/player/player.css'
import { computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { ArrowLeft, Pause, Play } from 'lucide-vue-next'
import { useRouter } from 'vue-router'
import type { SavedMedia } from '@/contracts'
import { isPreparing, openPlayerSetup, playerSetup } from '@/components/desktop/player-setup'
import FavoriteButton from '@/components/media/FavoriteButton.vue'
import { describe } from '@/components/media/describe'
import PlayerArt from '@/components/player/PlayerArt.vue'
import PlayerChannels from '@/components/player/PlayerChannels.vue'
import PlayerControls from '@/components/player/PlayerControls.vue'
import PlayerEnded from '@/components/player/PlayerEnded.vue'
import PlayerFailureScreen from '@/components/player/PlayerFailure.vue'
import PlayerOpening from '@/components/player/PlayerOpening.vue'
import { useControls } from '@/components/player/useControls'
import { formatClock } from '@/domain/duration'
import { errorMessage } from '@/domain/messages'
import { usePlayer } from '@/player/usePlayer'
import { usePlayerShortcuts } from '@/player/usePlayerShortcuts'
import { detailRoute } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { UiButton, UiIconButton, useToast } from '@/ui'

/** A second click may follow and make a double click. */
const DOUBLE_CLICK_MS = 200
const RESUME_NOTE_MS = 6_000
const ANSWER_MS = 600

const playback = usePlaybackStore()
const preferences = usePreferencesStore()
const catalog = useCatalogStore()
const router = useRouter()
const toast = useToast()

const root = useTemplateRef('root')
const video = useTemplateRef('video')
const player = usePlayer(video)
const { state, media } = player

const isOpening = computed(() => state.phase === 'opening')
const next = computed(() => playback.current?.next ?? null)
const isEpisodeOver = computed(() => state.phase === 'ended' && next.value !== null)

// ---------------------------------------------------------------- what is playing

const text = computed(() => (media.value ? describe(media.value) : { title: '' }))
const startAt = ref(0)
const isResuming = ref(false)
let resumeTimer: ReturnType<typeof setTimeout> | undefined
watch(() => playback.current, (current) => {
  clearTimeout(resumeTimer)
  isResuming.value = false
  startAt.value = current?.position ?? 0
}, { immediate: true })
watch(() => state.started, (started) => {
  if (!started || startAt.value === 0) return
  isResuming.value = true
  resumeTimer = setTimeout(() => { isResuming.value = false }, RESUME_NOTE_MS)
})

/** Folder of the provider the channel belongs to. */
const folder = computed(() => {
  if (media.value?.kind !== 'live') return null
  const id = catalog.itemById('live', media.value.id)?.categoryId
  return catalog.sections.live.data?.categories.find((category) => category.id === id) ?? null
})
const subtitle = computed(() => {
  const { episode, episodeTitle } = text.value
  const known = folder.value?.name ?? [episode, episodeTitle].filter(Boolean).join(', ')
  return [known, isResuming.value && `Reprise à ${formatClock(startAt.value)}`].filter(Boolean).join(', ')
})

/** An episode cannot be a favourite: its series is. */
const favorite = computed<SavedMedia>(() => {
  const current = media.value!
  if (current.kind !== 'episode' || !current.seriesId) return current
  const { seriesId: id, seriesTitle, title, poster } = current
  return { key: `series:${id}`, kind: 'series', id, title: seriesTitle || title, ...(poster ? { poster } : {}) }
})

// ---------------------------------------------------------------- bars and side panel

const isChannelsOpen = ref(false)
const { isShown, show } = useControls({
  root,
  mayHide: () => (state.phase === 'playing' || state.phase === 'buffering') && !state.soundOnly,
  isBusy: () => isChannelsOpen.value,
})
const toMain = () => root.value?.closest('main')?.focus()

function closeChannels() {
  isChannelsOpen.value = false
  root.value?.querySelector<HTMLElement>('[data-player-channels]')?.focus()
}
watch(folder, (known) => { if (!known) isChannelsOpen.value = false })

// A screen that goes away takes the focused button with it.
watch(() => [state.phase, media.value?.key], async () => {
  await nextTick()
  if (document.activeElement === document.body) toMain()
}, { flush: 'post' })

// ---------------------------------------------------------------- pointer

let pointer = { x: -1, y: -1 }
let clickTimer: ReturnType<typeof setTimeout> | undefined
/** A tap on a bare picture only brings the bars back. */
let wasHidden = false

function onPointerMove({ screenX: x, screenY: y }: PointerEvent) {
  // Browsers also send it when what is under a still pointer changes.
  if (x === pointer.x && y === pointer.y) return
  pointer = { x, y }
  show()
}

function onPointerDown() {
  wasHidden = !isShown.value
  show()
}

function onClick(event: MouseEvent) {
  clearTimeout(clickTimer)
  if (event.detail > 1 || !state.started) return
  if (event instanceof PointerEvent && event.pointerType === 'touch' && wasHidden) return
  clickTimer = setTimeout(toggle, DOUBLE_CLICK_MS)
}

function onDoubleClick() {
  clearTimeout(clickTimer)
  void player.fullscreen.toggle()
}

const answered = ref<{ id: number; paused: boolean } | null>(null)
let answerTimer: ReturnType<typeof setTimeout> | undefined
function toggle() {
  player.toggle()
  if (!state.started || state.phase === 'failed') return
  answered.value = { id: (answered.value?.id ?? 0) + 1, paused: state.paused }
  clearTimeout(answerTimer)
  answerTimer = setTimeout(() => { answered.value = null }, ANSWER_MS)
}

// ---------------------------------------------------------------- keyboard

const ended = useTemplateRef<InstanceType<typeof PlayerEnded>>('ended')

usePlayerShortcuts({
  seekStep: () => preferences.values.seekStep,
  toggle,
  seekBy: player.seekBy,
  changeVolume: (difference) => player.setVolume(state.volume + difference),
  toggleMute: player.toggleMute,
  toggleFullscreen: () => { void player.fullscreen.toggle() },
  zap: (direction) => { void playback.zap(direction) },
  closeMenu() {
    if (!isChannelsOpen.value) return ended.value?.cancel() ?? false
    closeChannels()
    return true
  },
  leaveFullscreen() {
    if (!player.fullscreen.isFullscreen.value) return false
    void player.fullscreen.set(false)
    return true
  },
  close: player.close,
})

// ---------------------------------------------------------------- end, VLC, preparation

watch(() => state.phase, (phase) => {
  if (phase === 'ended' && !next.value) leaveToDetail()
})

/** Page of the film or of the series. The one it was started from is found again as it was. */
function leaveToDetail() {
  if (!media.value) return
  const target = detailRoute(media.value)
  const { back } = window.history.state as { back?: string | null }
  if (back && router.resolve(back).path === router.resolve(target).path) player.close()
  // The shell stops playback when the address changes.
  else void router.replace(target)
}

async function openInVlc() {
  const error = await player.openInVlc()
  if (error) toast.show({ message: errorMessage(error), tone: 'error' })
}

watch(() => playerSetup.value?.available, (isReady) => {
  if (isReady && state.failure?.code === 'ffmpeg_missing') player.retry()
})

onBeforeUnmount(() => {
  for (const timer of [resumeTimer, clickTimer, answerTimer]) clearTimeout(timer)
})
</script>
