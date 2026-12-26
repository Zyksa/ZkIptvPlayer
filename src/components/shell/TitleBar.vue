<template>
  <section class="titlebar" aria-label="Fenêtre" data-ui-persistent data-tauri-drag-region>
    <span class="titlebar-name" data-tauri-drag-region>
      <img src="/logo.svg" alt="" width="18" height="18" draggable="false" data-tauri-drag-region>
      ZkPlayer
    </span>
    <span class="titlebar-playing" data-tauri-drag-region>{{ playing }}</span>
    <span id="titlebar-status" class="titlebar-status" />
    <div class="titlebar-buttons">
      <button
        type="button"
        class="titlebar-button"
        :aria-label="isFullscreen ? 'Quitter le plein écran' : 'Plein écran'"
        :title="isFullscreen ? 'Quitter le plein écran (F11)' : 'Plein écran (F11)'"
        @click="toggle"
      >
        <component :is="isFullscreen ? Minimize2 : Maximize2" aria-hidden="true" />
      </button>
      <button type="button" class="titlebar-button" aria-label="Réduire" title="Réduire" @click="run('minimize')">
        <Minus aria-hidden="true" />
      </button>
      <button type="button" class="titlebar-button" aria-label="Agrandir ou restaurer" title="Agrandir ou restaurer" @click="run('toggleMaximize')">
        <Square aria-hidden="true" />
      </button>
      <button type="button" class="titlebar-button" data-close aria-label="Fermer ZkPlayer" title="Fermer ZkPlayer" @click="run('close')">
        <X aria-hidden="true" />
      </button>
    </div>
  </section>
</template>

<script setup lang="ts">
// The window has no frame of its own. This bar stays above dialogs and the player, and works behind them.
import { computed } from 'vue'
import { Maximize2, Minimize2, Minus, Square, X } from 'lucide-vue-next'
import { describe } from '@/components/media/describe'
import { getPlatform } from '@/platform'
import { useFullscreen } from '@/player/useFullscreen'
import { usePlaybackStore } from '@/stores/playback'

const playback = usePlaybackStore()
const { isFullscreen, toggle } = useFullscreen()

const playing = computed(() => {
  if (!playback.current) return ''
  const { title, episode } = describe(playback.current.media)
  return episode ? `${title}, ${episode}` : title
})

function run(action: 'minimize' | 'toggleMaximize' | 'close') {
  // Nothing to say when it fails: the window simply stays as it is.
  void getPlatform().desktop?.window[action]().catch(() => undefined)
}
</script>
