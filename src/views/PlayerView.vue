<template>
  <div class="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
    <h1 class="screen-title">{{ playback.current?.media.title }}</h1>
    <UiButton data-autofocus @click="playback.stop()">Fermer</UiButton>
  </div>
</template>

<script setup lang="ts">
// Placeholder. Player of the desktop application. Mounted by the shell as long as `playback.current` is set,
// below the title bar; `playback.stop()` closes it.
import { usePlaybackStore } from '@/stores/playback'
import { UiButton } from '@/ui'

const playback = usePlaybackStore()
</script>
