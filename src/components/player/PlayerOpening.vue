<template>
  <div class="player-card">
    <PlayerArt :media="media" />
    <!-- The title bar of the player already gives it to screen readers. -->
    <p class="player-card-title" aria-hidden="true">{{ text.title }}</p>
    <p v-if="note" class="player-card-note" aria-hidden="true">{{ note }}</p>
    <UiProgress class="player-card-progress" label="Ouverture" />
    <p class="player-card-step" role="status">{{ step }}</p>
  </div>
</template>

<script setup lang="ts">
// Opening takes a few seconds with most providers: what is coming, and what is happening meanwhile.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { SavedMedia } from '@/contracts'
import { describe } from '@/components/media/describe'
import { formatClock } from '@/domain/duration'
import type { PlayerState } from '@/player/types'
import { UiProgress } from '@/ui'
import PlayerArt from './PlayerArt.vue'

const SLOW_MS = 8_000

const props = defineProps<{ media: SavedMedia; state: Readonly<PlayerState>; startAt: number }>()

const text = computed(() => describe(props.media))
const note = computed(() => [
  text.value.episode, text.value.episodeTitle, props.startAt > 0 && `Reprise à ${formatClock(props.startAt)}`,
].filter(Boolean).join(', '))

const isSlow = ref(false)
const timer = setTimeout(() => { isSlow.value = true }, SLOW_MS)
onBeforeUnmount(() => clearTimeout(timer))

const isAnotherWay = ref(false)
watch(() => props.state.mode, (_, previous) => { if (previous !== null) isAnotherWay.value = true })

const step = computed(() => {
  if (props.state.mode === null) return 'Préparation de la lecture…'
  if (isAnotherWay.value) return "Pas encore d'image, nouvel essai d'une autre façon…"
  if (isSlow.value) return 'Le serveur met du temps à répondre…'
  return props.state.audioTracks.length > 0 ? "Réception de l'image…" : 'Connexion au serveur…'
})
</script>
