<template>
  <UiState
    kind="error"
    class="player-failure"
    :title="text.title"
    :message="text.message"
    v-bind="needsSetup ? {} : { onRetry: player.retry }"
  >
    <template #actions>
      <UiButton v-if="needsSetup" variant="primary" @click="emit('prepare')">
        {{ isPreparing ? 'Suivre la préparation' : 'Préparer le lecteur' }}
      </UiButton>
      <UiButton v-if="canZap" @click="emit('nextChannel')">Chaîne suivante</UiButton>
      <UiButton v-if="player.state.canTryAnother && !needsSetup" @click="player.tryAnother">Essayer autrement</UiButton>
      <UiButton :loading="player.isOpeningVlc.value" @click="emit('vlc')">
        {{ player.isOpeningVlc.value ? 'Ouverture de VLC…' : 'Ouvrir dans VLC' }}
      </UiButton>
    </template>
  </UiState>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { describeFailure } from '@/player/failure'
import type { PlayerFailure } from '@/player/types'
import type { Player } from '@/player/usePlayer'
import { UiButton, UiState } from '@/ui'

const props = defineProps<{
  failure: PlayerFailure
  player: Player
  canZap: boolean
  /** The player is being prepared. */
  isPreparing: boolean
}>()
const emit = defineEmits<{ nextChannel: []; vlc: []; prepare: [] }>()

const text = computed(() => describeFailure(props.failure, props.player.state.kind))
const needsSetup = computed(() => props.failure.code === 'ffmpeg_missing')
</script>
