<template>
  <StoppedScreen v-if="hasQuit" />
  <UpdateScreen v-else-if="currentUpdate" :update="currentUpdate" />
  <SplashScreen v-else-if="!isStarted" />
  <RouterView v-else />
  <GlobalDialogs />
  <SignOutDialog />
  <UiToastHost />
</template>

<script setup lang="ts">
import '@/components/shell/shell.css'
import { onMounted, ref, watch, watchEffect } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import GlobalDialogs from '@/components/media/GlobalDialogs.vue'
import SignOutDialog from '@/components/shell/SignOutDialog.vue'
import SplashScreen from '@/components/shell/SplashScreen.vue'
import StoppedScreen from '@/components/shell/StoppedScreen.vue'
import UpdateScreen from '@/components/shell/UpdateScreen.vue'
import { currentUpdate } from '@/components/shell/auto-update'
import { connectStores } from '@/components/shell/connect-stores'
import { hasQuit, trackLocalServer } from '@/components/shell/local-server'
import { useLostFocus } from '@/components/shell/lost-focus'
import { useShellBanners } from '@/components/shell/shell-banners'
import { checkVlc, trackVlc } from '@/components/shell/vlc-check'
import { useVlcSync } from '@/composables/useVlcSync'
import { leaveApp, openFirstScreen, preloadScreens } from '@/router'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { UiToastHost } from '@/ui'

const router = useRouter()

connectStores()
useVlcSync()
useLostFocus()
useShellBanners()
trackVlc()

const session = useSessionStore()
const preferences = usePreferencesStore()

trackLocalServer(() => {
  void checkVlc()
  if (session.phase === 'ready' && session.error) void session.retry()
})

watchEffect(() => {
  const { dataset } = document.documentElement
  if (preferences.values.uiScale === 'large') dataset.scale = 'large'
  else delete dataset.scale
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
