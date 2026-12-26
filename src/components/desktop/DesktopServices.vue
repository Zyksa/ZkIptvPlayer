<template>
  <!-- The title bar is not there while a video is in fullscreen. -->
  <Teleport v-if="hasTitleBar" to="#titlebar-status">
    <button v-if="isPreparing" type="button" class="desktop-status" title="Voir la préparation du lecteur" @click="openPlayerSetup">
      <span class="desktop-status-text">Préparation du lecteur,</span> {{ setupPercent }} %
    </button>
    <button v-else-if="updatePercent !== undefined" type="button" class="desktop-status" title="Voir la mise à jour" @click="openUpdate">
      Mise à jour{{ updatePercent === null ? '…' : `, ${updatePercent} %` }}
    </button>
  </Teleport>
  <PlayerSetupDialog />
  <UpdateDialog v-if="updater" :updater="updater" />
</template>

<script setup lang="ts">
// Desktop only, mounted once on every screen, connection page included.
import './desktop.css'
import { computed, onMounted, watch } from 'vue'
import { BANNER_PRIORITY, useBanner, type Banner } from '@/components/shell/banners'
import { getUpdater } from '@/platform'
import { useFullscreen } from '@/player/useFullscreen'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { useToast } from '@/ui'
import PlayerSetupDialog from './PlayerSetupDialog.vue'
import UpdateDialog from './UpdateDialog.vue'
import {
  PLAYER_SIZE_MB, checkPlayerSetup, isPlayerSetupOpen, isPreparing, isPutOff, openPlayerSetup, playerSetup, preparePlayer,
  putOffPlayerSetup,
} from './player-setup'
import { setupRatio } from './setup-ratio'
import { checkQuietly, dismissUpdate, dismissedPhase, followUpdates, isUpdateOpen, openUpdate } from './updates'

const session = useSessionStore()
const playback = usePlaybackStore()
const preferences = usePreferencesStore()
const toast = useToast()
const { isFullscreen } = useFullscreen()
const updater = getUpdater()

const hasTitleBar = computed(() => !(isFullscreen.value && playback.current !== null))

// ---------------------------------------------------------------- the player

const setupPercent = computed(() => (playerSetup.value ? Math.round(setupRatio(playerSetup.value) * 100) : 0))

useBanner(BANNER_PRIORITY.playerMissing, (): Banner | null => {
  const status = playerSetup.value
  if (!status || status.available || session.phase !== 'ready' || isPreparing.value) return null
  const later = { label: 'Plus tard', run: putOffPlayerSetup }
  if (status.phase === 'error') {
    if (isPlayerSetupOpen.value || isPutOff.value) return null
    return {
      tone: 'warning',
      message: "La préparation du lecteur n'a pas abouti.",
      actions: [{ label: 'Réessayer', run: () => { void preparePlayer() } }, { label: 'Détails', run: () => { isPlayerSetupOpen.value = true } }, later],
      onlyInside: true,
    }
  }
  if (isPutOff.value) return null
  return {
    tone: 'info',
    message: `Le lecteur reste à préparer (${PLAYER_SIZE_MB} Mo à télécharger). Sans lui, beaucoup de vidéos ne s'ouvrent pas dans ZkPlayer.`,
    actions: [{ label: 'Préparer', run: () => { void preparePlayer() } }, later],
    onlyInside: true,
  }
})

watch(isPreparing, (running, wasRunning) => {
  if (wasRunning && !running && playerSetup.value?.available && !isPlayerSetupOpen.value) toast.show({ message: 'Le lecteur est prêt' })
})

// ---------------------------------------------------------------- updates

/** undefined: nothing is running. null: running, size unknown. */
const updatePercent = computed(() => {
  const state = updater?.state.value
  if (state?.phase !== 'downloading') return undefined
  return state.totalBytes ? Math.min(100, Math.round((state.receivedBytes / state.totalBytes) * 100)) : null
})

useBanner(BANNER_PRIORITY.update, (): Banner | null => {
  const state = updater?.state.value
  if (!state || isUpdateOpen.value || dismissedPhase.value === state.phase) return null
  const shown = (message: string, label: string, tone: Banner['tone'] = 'info'): Banner =>
    ({ tone, message, actions: [{ label, run: openUpdate }], onDismiss: dismissUpdate })
  switch (state.phase) {
    case 'available': return shown(`ZkPlayer ${state.update.version} est disponible.`, 'Voir les nouveautés')
    case 'downloaded': return shown(`ZkPlayer ${state.update.version} est prêt à être installé.`, 'Installer')
    case 'installed': return shown(`ZkPlayer ${state.update.version} est installé. Il reste à redémarrer.`, 'Redémarrer')
    // The settings already say that a check failed.
    case 'failed': return state.step === 'check' ? null : shown("La mise à jour n'a pas abouti.", 'Reprendre', 'warning')
    default: return null
  }
})

if (updater) followUpdates(updater)
watch(() => preferences.values.checkUpdates, (isWanted) => {
  if (isWanted && updater) void checkQuietly(updater)
}, { immediate: true })

onMounted(checkPlayerSetup)
</script>
