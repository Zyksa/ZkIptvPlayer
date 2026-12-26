<template>
  <span class="player-art" :data-kind="media.kind === 'live' ? 'live' : undefined">
    <SafeImage
      :key="media.key"
      :src="media.poster"
      :title="title"
      :width="media.kind === 'live' ? 192 : 144"
      :fit="media.kind === 'live' ? 'contain' : 'cover'"
      eager
    />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { SavedMedia } from '@/contracts'
import SafeImage from '@/components/media/SafeImage.vue'
import { describe } from '@/components/media/describe'

const props = defineProps<{ media: SavedMedia }>()
const title = computed(() => describe(props.media).title)
</script>
