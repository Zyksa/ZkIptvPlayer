<template>
  <div class="player-bottom player-bar" role="group" aria-label="Commandes de lecture">
    <PlayerProgress v-if="!isLive && state.started && !hasFailed" :player="player" :step="step" />

    <div class="player-group">
      <UiIconButton v-if="canZap" label="Chaîne précédente" @click="emit('zap', -1)"><SkipBack aria-hidden="true" /></UiIconButton>
      <UiIconButton v-if="canMove" :label="`Reculer de ${step} secondes`" @click="player.seekBy(-step)"><Undo2 aria-hidden="true" /></UiIconButton>
      <UiIconButton v-if="!hasFailed" variant="solid" size="lg" :label="state.paused ? 'Lire' : 'Mettre en pause'" @click="player.toggle">
        <component :is="state.paused ? Play : Pause" fill="currentColor" aria-hidden="true" />
      </UiIconButton>
      <UiIconButton v-if="canMove" :label="`Avancer de ${step} secondes`" @click="player.seekBy(step)"><Redo2 aria-hidden="true" /></UiIconButton>
      <UiIconButton v-if="canZap" label="Chaîne suivante" @click="emit('zap', 1)"><SkipForward aria-hidden="true" /></UiIconButton>
      <UiIconButton v-if="next" :label="`Épisode suivant : ${shortTitle(next)}`" @click="emit('playNext')"><SkipForward aria-hidden="true" /></UiIconButton>
    </div>

    <div class="player-group player-tools">
      <PlayerVolume :player="player" />
      <UiMenu v-if="audioItems.length > 1" label="Langue audio" align="end" :items="audioItems" @select="selectAudio">
        <template #trigger="{ props: trigger }">
          <UiIconButton label="Langue audio" v-bind="trigger"><AudioLines aria-hidden="true" /></UiIconButton>
        </template>
      </UiMenu>
      <UiMenu v-if="state.subtitleTracks.length > 0" label="Sous-titres" align="end" :items="subtitleItems" @select="selectSubtitles">
        <template #trigger="{ props: trigger }">
          <UiIconButton label="Sous-titres" v-bind="trigger"><Captions aria-hidden="true" /></UiIconButton>
        </template>
      </UiMenu>
      <UiIconButton v-if="hasChannels" label="Chaînes du dossier" :aria-expanded="isChannelsOpen" data-player-channels @click="emit('toggleChannels')">
        <List aria-hidden="true" />
      </UiIconButton>
      <UiMenu label="Options de lecture" align="end" :items="optionItems" @select="selectOption">
        <template #trigger="{ props: trigger }">
          <UiIconButton label="Options" v-bind="trigger"><Settings2 aria-hidden="true" /></UiIconButton>
        </template>
      </UiMenu>
      <UiIconButton :label="isFullscreen ? 'Quitter le plein écran (F)' : 'Plein écran (F)'" @click="player.fullscreen.toggle">
        <component :is="isFullscreen ? Minimize : Maximize" aria-hidden="true" />
      </UiIconButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  AudioLines, Captions, ExternalLink, List, Maximize, Minimize, Pause, Play, Redo2,
  Settings2, SkipBack, SkipForward, Undo2, Wrench,
} from 'lucide-vue-next'
import type { Preferences, SavedMedia } from '@/contracts'
import { shortTitle } from '@/components/media/describe'
import type { Player } from '@/player/usePlayer'
import { UiIconButton, UiMenu, type MenuItem } from '@/ui'
import PlayerProgress from './PlayerProgress.vue'
import PlayerVolume from './PlayerVolume.vue'
import { nameTracks } from './track-names'

const SPEEDS: readonly Preferences['speed'][] = [0.5, 0.75, 1, 1.25, 1.5, 2]
const AUTOMATIC = 'auto'
const NONE = 'none'

const props = defineProps<{
  player: Player
  /** Seconds of the "back" and "forward" buttons. */
  step: number
  canZap: boolean
  next: SavedMedia | null
  hasChannels: boolean
  isChannelsOpen: boolean
}>()
const emit = defineEmits<{ zap: [direction: 1 | -1]; playNext: []; toggleChannels: []; vlc: []; prepare: [] }>()

const { state } = props.player
const isFullscreen = props.player.fullscreen.isFullscreen
const isLive = computed(() => state.kind === 'live')
const hasFailed = computed(() => state.phase === 'failed')
const canMove = computed(() => !isLive.value && state.started && state.seekable && !hasFailed.value)

// ---------------------------------------------------------------- tracks

const audioItems = computed<MenuItem[]>(() => {
  const names = nameTracks(state.audioTracks)
  const tracks = state.audioTracks.map(({ id }, index): MenuItem => (
    { id: String(id), ...names[index], kind: 'radio', checked: state.audioTrack === id }))
  // A playlist always tells which track it plays.
  if (tracks.length < 2 || state.mode === 'hls') return tracks
  return [{ id: AUTOMATIC, label: 'Automatique', kind: 'radio', checked: state.audioTrack === null }, ...tracks]
})
const selectAudio = (id: string) => props.player.selectAudioTrack(id === AUTOMATIC ? null : Number(id))

const subtitleItems = computed<MenuItem[]>(() => {
  const names = nameTracks(state.subtitleTracks)
  return [
    { id: NONE, label: 'Désactivés', kind: 'radio', checked: state.subtitleTrack === null },
    ...state.subtitleTracks.map(({ id }, index): MenuItem => (
      { id: String(id), ...names[index], kind: 'radio', checked: state.subtitleTrack === id })),
  ]
})
const selectSubtitles = (id: string) => props.player.selectSubtitleTrack(id === NONE ? null : Number(id))

// ---------------------------------------------------------------- options

const speedLabel = (speed: number) => (speed === 1 ? 'Normale' : `${speed.toLocaleString('fr-FR')} fois`)

const optionItems = computed<MenuItem[]>(() => {
  const { boost, pictureInPicture, isOpeningVlc } = props.player
  const items: MenuItem[] = isLive.value ? [] : SPEEDS.map((speed) => (
    { id: `speed:${speed}`, label: speedLabel(speed), kind: 'radio', checked: state.speed === speed, group: 'Vitesse' }))
  items.push({ id: 'boost', label: 'Amplifier le son', kind: 'checkbox', checked: boost.isOn.value })
  if (pictureInPicture.isSupported && state.started && !state.soundOnly) {
    items.push({ id: 'pip', label: 'Image dans une petite fenêtre', kind: 'checkbox', checked: pictureInPicture.isActive.value })
  }
  items.push({ id: 'vlc', label: 'Ouvrir dans VLC', icon: ExternalLink, disabled: isOpeningVlc.value })
  if (state.limited) items.push({ id: 'prepare', label: 'Préparer le lecteur', hint: "Si une vidéo n'a pas de son ou pas d'image", icon: Wrench })
  return items
})

function selectOption(id: string) {
  const speed = SPEEDS.find((candidate) => id === `speed:${candidate}`)
  if (speed) props.player.setSpeed(speed)
  else if (id === 'boost') props.player.boost.toggle()
  else if (id === 'pip') void props.player.pictureInPicture.toggle()
  else if (id === 'vlc') emit('vlc')
  else emit('prepare')
}
</script>
