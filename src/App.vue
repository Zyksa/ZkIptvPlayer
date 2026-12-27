<template>
  <TitleBar v-if="hasTitleBar" />
  <StoppedScreen v-if="hasQuit" />
  <SplashScreen v-else-if="!isStarted" />
  <RouterView v-else />
  <DesktopServices v-if="isDesktop && isStarted" />
  <GlobalDialogs />
  <SignOutDialog />
  <UiToastHost />
</template>

<script setup lang="ts">
import '@/components/shell/shell.css'
import { computed, defineAsyncComponent, onMounted, ref, watch, watchEffect } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import GlobalDialogs from '@/components/media/GlobalDialogs.vue'
import SignOutDialog from '@/components/shell/SignOutDialog.vue'
import SplashScreen from '@/components/shell/SplashScreen.vue'
import StoppedScreen from '@/components/shell/StoppedScreen.vue'
import TitleBar from '@/components/shell/TitleBar.vue'
import { connectStores } from '@/components/shell/connect-stores'
import { hasQuit, trackLocalServer } from '@/components/shell/local-server'
import { useLostFocus } from '@/components/shell/lost-focus'
import { useShellBanners } from '@/components/shell/shell-banners'
import { checkVlc, trackVlc } from '@/components/shell/vlc-check'
import { useVlcSync } from '@/composables/useVlcSync'
import { getPlatform } from '@/platform'
import { useFullscreen } from '@/player/useFullscreen'
import { leaveApp, openFirstScreen, preloadScreens } from '@/router'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { UiToastHost } from '@/ui'

const DesktopServices = defineAsyncComponent(() => import('@/components/desktop/DesktopServices.vue'))

const router = useRouter()
const isDesktop = getPlatform().mode === 'desktop'

connectStores()
useVlcSync()
useLostFocus()
useShellBanners()
trackVlc()

const session = useSessionStore()
const playback = usePlaybackStore()
const preferences = usePreferencesStore()

trackLocalServer(() => {
  void checkVlc()
  if (session.phase === 'ready' && session.error) void session.retry()
})

// In full screen, the picture takes the whole screen: the player has its own controls.
const { isFullscreen } = useFullscreen()
const hasTitleBar = computed(() => isDesktop && !(isFullscreen.value && playback.current !== null))

watchEffect(() => {
  const { dataset, style } = document.documentElement
  if (preferences.values.uiScale === 'large') dataset.scale = 'large'
  else delete dataset.scale
  if (isDesktop && !hasTitleBar.value) style.setProperty('--inset-top', '0px')
  else style.removeProperty('--inset-top')
})

/** The first screen is chosen: the session is known, and the address is the right one. */
const isStarted = ref(false)

watch(() => session.phase, (phase, previous) => {
  if (isStarted.value && phase === 'signed_out') void leaveApp(router, previous === 'ready')
})

onMounted(async () => {
  preloadScreens()
  await session.start()
  await openFirstScreen(router)
  isStarted.value = true
})
</script>
