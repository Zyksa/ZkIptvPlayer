<template>
  <header class="topbar">
    <UiIconButton label="Précédent" :disabled="!canReturn" @click="goBack(router)"><ArrowLeft aria-hidden="true" /></UiIconButton>
    <SearchBox ref="search" />
    <UiIconButton v-if="canGoFullscreen" class="topbar-fullscreen" label="Plein écran" :pressed="isFullscreen" @click="toggle">
      <component :is="isFullscreen ? Minimize : Maximize" aria-hidden="true" />
    </UiIconButton>
    <slot />
  </header>
</template>

<script setup lang="ts">
import { ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Maximize, Minimize } from 'lucide-vue-next'
import { getPlatform } from '@/platform'
import { useFullscreen } from '@/player/useFullscreen'
import { canGoBack, goBack } from '@/router'
import { UiIconButton } from '@/ui'
import SearchBox from './SearchBox.vue'

defineSlots<{ default?(): unknown }>()

const route = useRoute()
const router = useRouter()
const search = useTemplateRef('search')
const { isFullscreen, toggle } = useFullscreen()
// The desktop application has this button in its title bar.
const canGoFullscreen = getPlatform().mode === 'web' && document.fullscreenEnabled

const canReturn = ref(false)
watch(() => route.fullPath, () => { canReturn.value = canGoBack() || route.meta.parent !== undefined }, { immediate: true })

defineExpose({ focusSearch: () => search.value?.focus() })
</script>
