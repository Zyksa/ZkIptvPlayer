<template>
  <section v-if="current" class="playback" aria-label="Lecture en cours">
    <SeekBar v-if="canSeek" :key="current.media.key" :position="position" :duration="current.duration" :step="step" @seek="playback.seekTo" />
    <div class="playback-row">
      <span class="playback-art" :data-kind="current.media.kind === 'live' ? 'live' : undefined">
        <SafeImage :key="current.media.key" :src="current.media.poster" :title="text.title" :width="56" :fit="current.media.kind === 'live' ? 'contain' : 'cover'" />
      </span>
      <div class="playback-text">
        <p class="playback-title" :title="title">{{ title }}</p>
        <p class="playback-state" role="status" :data-failed="hasFailed ? '' : undefined">{{ state }}</p>
      </div>

      <div v-if="hasFailed" class="playback-controls">
        <UiButton @click="playback.play(current.media)"><template #icon><RotateCw aria-hidden="true" /></template>Réessayer</UiButton>
        <UiButton v-if="isLive && playback.canZap" @click="playback.zap(1)">Chaîne suivante</UiButton>
      </div>
      <div v-else class="playback-controls" role="group" aria-label="Commandes de lecture">
        <UiIconButton v-if="isLive && playback.canZap" label="Chaîne précédente" @click="playback.zap(-1)"><SkipBack aria-hidden="true" /></UiIconButton>
        <UiIconButton v-if="canSeek" :label="`Reculer de ${step} secondes`" @click="playback.seekBy(-step)"><Undo2 aria-hidden="true" /></UiIconButton>
        <UiIconButton
          v-if="current.phase !== 'ended'"
          variant="solid"
          size="lg"
          :label="current.phase === 'paused' ? 'Reprendre' : 'Mettre en pause'"
          :disabled="!isRunning"
          @click="playback.toggle()"
        >
          <component :is="current.phase === 'paused' ? Play : Pause" fill="currentColor" aria-hidden="true" />
        </UiIconButton>
        <UiIconButton v-if="canSeek" :label="`Avancer de ${step} secondes`" @click="playback.seekBy(step)"><Redo2 aria-hidden="true" /></UiIconButton>
        <UiIconButton v-if="isLive && playback.canZap" label="Chaîne suivante" @click="playback.zap(1)"><SkipForward aria-hidden="true" /></UiIconButton>
        <UiIconButton v-if="current.next" :label="`Épisode suivant : ${nameOf(current.next)}`" :disabled="current.phase === 'opening'" @click="playback.playNext()">
          <SkipForward aria-hidden="true" />
        </UiIconButton>
      </div>

      <p v-if="canSeek" class="playback-time">{{ formatClock(position) }} / {{ formatClock(current.duration) }}</p>
      <UiIconButton class="playback-stop" :label="isOver ? 'Fermer' : 'Arrêter la lecture'" @click="playback.stop()">
        <component :is="isOver ? X : Square" :fill="isOver ? 'none' : 'currentColor'" aria-hidden="true" />
      </UiIconButton>
    </div>
  </section>
</template>

<script setup lang="ts">
// Web mode: what VLC is playing, and the remote control that goes with it.
import '@/components/media/media.css'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Pause, Play, Redo2, RotateCw, SkipBack, SkipForward, Square, Undo2, X } from 'lucide-vue-next'
import type { SavedMedia } from '@/contracts'
import SafeImage from '@/components/media/SafeImage.vue'
import { describe } from '@/components/media/describe'
import { formatClock } from '@/domain/duration'
import { errorMessage } from '@/domain/messages'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { UiButton, UiIconButton, useToast } from '@/ui'
import SeekBar from './SeekBar.vue'

const playback = usePlaybackStore()
const preferences = usePreferencesStore()
const toast = useToast()

const current = computed(() => playback.current)
const step = computed(() => preferences.values.seekStep)
const isLive = computed(() => current.value?.media.kind === 'live')
const isRunning = computed(() => current.value?.phase === 'playing' || current.value?.phase === 'paused')
const hasFailed = computed(() => current.value?.phase === 'failed')
const isOver = computed(() => hasFailed.value || current.value?.phase === 'ended')
const canSeek = computed(() => isRunning.value && !isLive.value && current.value!.tracked && current.value!.duration > 0)

function nameOf(media: SavedMedia): string {
  const { title, episode } = describe(media)
  return episode ? `${title}, ${episode}` : title
}
const text = computed(() => (current.value ? describe(current.value.media) : { title: '' }))
const title = computed(() => (current.value ? nameOf(current.value.media) : ''))

const state = computed(() => {
  if (!current.value) return ''
  const { phase, tracked } = current.value
  if (phase === 'failed') {
    if (playback.error) return errorMessage(playback.error)
    return isLive.value ? 'Cette chaîne ne répond pas' : 'Cette vidéo ne répond pas'
  }
  if (phase === 'opening') return 'Ouverture dans VLC…'
  if (phase === 'ended') return 'Épisode terminé'
  if (!tracked && !isLive.value) return 'Lecture dans VLC. La position ne pourra pas être enregistrée.'
  return phase === 'paused' ? 'En pause dans VLC' : 'Lecture dans VLC'
})

// An order that VLC did not take, while the video goes on.
watch(() => playback.error, (error) => {
  if (error && !hasFailed.value && error.code !== 'server_stopped') toast.show({ message: errorMessage(error), tone: 'error' })
})

// The position is read every few seconds; the clock moves on its own in between.
const reading = ref({ position: 0, at: 0 })
const now = ref(0)
watch(() => [current.value?.media.key, current.value?.position, current.value?.phase], () => {
  now.value = Date.now()
  reading.value = { position: current.value?.position ?? 0, at: now.value }
}, { immediate: true })
const position = computed(() => {
  const { position: read, at } = reading.value
  const elapsed = current.value?.phase === 'playing' ? Math.max(0, now.value - at) / 1_000 : 0
  return Math.min(read + elapsed, current.value?.duration || Infinity)
})
const timer = setInterval(() => { if (current.value?.phase === 'playing') now.value = Date.now() }, 1_000)
onBeforeUnmount(() => clearInterval(timer))
</script>
