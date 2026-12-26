<template>
  <div class="folder-card">
    <span class="folder-card-covers" aria-hidden="true">
      <span v-for="media in covers" :key="media.key">
        <SafeImage :src="media.poster" :title="media.seriesTitle ?? media.title" :width="100" :fit="media.kind === 'live' ? 'contain' : 'cover'" />
      </span>
      <Folder v-if="covers.length === 0" />
    </span>
    <div class="folder-card-text">
      <span class="folder-card-name">
        <RouterLink class="media-main" :to="folderRoute(folder.id)" :title="folder.name" :tabindex="tabindex" :aria-describedby="countId">
          <span class="media-title media-title-one">{{ folder.name }}</span>
        </RouterLink>
        <span :id="countId" class="folder-card-count">{{ countOf(folder.items.length) }}</span>
      </span>
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
// One of the user's own folders, with the first pictures it holds.
import './library.css'
import '@/components/media/media.css'
import { computed, useId } from 'vue'
import { RouterLink } from 'vue-router'
import { Folder } from 'lucide-vue-next'
import { SafeImage, useItemTabindex } from '@/components/media'
import type { CustomFolder } from '@/contracts'
import { folderRoute } from '@/router/links'
import { countOf } from './count'

const props = defineProps<{ folder: CustomFolder }>()
defineSlots<{ default?(): unknown }>()

const countId = useId()
const tabindex = useItemTabindex()
const covers = computed(() => props.folder.items.slice(0, 3))
</script>
