<template>
  <!-- Kept as it is behind the player, but neither painted nor reachable. -->
  <div class="shell" :class="{ invisible: isPlayerOpen }" :inert="isPlayerOpen">
    <a class="ui-skip-link" href="#main" @click.prevent="main?.focus()">Aller au contenu</a>
    <div class="shell-row">
      <aside v-if="!isNarrow" class="shell-side" aria-label="Navigation et compte">
        <p v-if="isWeb" class="shell-name"><img src="/logo.svg" alt="" width="28" height="28"><span>ZkPlayer</span></p>
        <MainNav />
        <AccountMenu />
      </aside>
      <div class="shell-body">
        <TopBar ref="topbar"><AccountMenu v-if="isNarrow" compact /></TopBar>
        <GlobalBanner />
        <main id="main" ref="main" class="shell-main" tabindex="-1">
          <RouterView v-slot="{ Component }" :route="screen">
            <component :is="Component" :key="screenKey" />
          </RouterView>
        </main>
      </div>
    </div>
    <div ref="bottom" class="shell-bottom">
      <PlaybackBar v-if="isWeb" />
      <MainNav v-if="isNarrow" tabs />
    </div>
    <p class="sr-only" role="status">{{ announced }}</p>
  </div>

  <main v-if="isPlayerOpen" ref="player" class="shell-player" tabindex="-1"><PlayerView /></main>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { useHotkeys } from '@/composables/useHotkeys'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { screenTitle } from '@/composables/usePageTitle'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { getPlatform } from '@/platform'
import { useFullscreen } from '@/player/useFullscreen'
import { goBack, loadPlayer } from '@/router'
import { provideScreenRoute } from '@/router/screen-route'
import { usePlaybackStore } from '@/stores/playback'
import AccountMenu from './AccountMenu.vue'
import GlobalBanner from './GlobalBanner.vue'
import MainNav from './MainNav.vue'
import PlaybackBar from './PlaybackBar.vue'
import TopBar from './TopBar.vue'

const PlayerView = defineAsyncComponent(loadPlayer)

const { mode, capabilities } = getPlatform()
const isWeb = mode === 'web'
const router = useRouter()
const route = useRoute()
const playback = usePlaybackStore()
const isNarrow = useMediaQuery('(max-width: 639px)')

const main = useTemplateRef('main')
const topbar = useTemplateRef('topbar')
const bottom = useTemplateRef('bottom')
const player = useTemplateRef('player')
provideScrollContainer(main)

const isPlayerOpen = computed(() => capabilities.inAppPlayer && playback.current !== null)

// ---------------------------------------------------------------- screens

const screen = provideScreenRoute()
/** Two films are two screens, each with its own scroll position. A folder or a sort order is not another screen. */
const screenKey = computed(() => {
  const { matched, params } = screen.value
  return `${matched[1]?.path}|${matched.length > 2 ? '' : Object.values(params).join('/')}`
})

const title = computed(() => screenTitle.value ?? screen.value.meta.title)
watch(() => (isPlayerOpen.value ? playback.current?.media.title : title.value), (next) => { document.title = next ? `${next} - ZkPlayer` : 'ZkPlayer' }, { immediate: true })

/** Screen readers say nothing when only the content changes. */
const announced = ref('')
watch(() => screen.value.path, async (_, previous) => {
  const cameFromSearch = router.resolve(previous).name === 'search'
  await nextTick()
  announced.value = title.value ?? ''
  const { activeElement } = document
  // The link that was pressed is gone, or the search field no longer is about this screen.
  if (!activeElement || activeElement === document.body
    || (cameFromSearch && screen.value.name !== 'search' && activeElement.closest('[role="search"]'))) main.value?.focus()
})

// ---------------------------------------------------------------- player of the desktop application

let focused: HTMLElement | null = null

// The player has its own address, so that "Précédent" closes it.
watch(isPlayerOpen, async (isOpen) => {
  if (isOpen) {
    focused = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (route.name !== 'player') await router.push({ name: 'player' })
    if (!player.value?.contains(document.activeElement)) player.value?.focus()
    return
  }
  if (route.name === 'player') goBack(router)
  await nextTick()
  if (focused?.isConnected) focused.focus()
  else main.value?.focus()
  focused = null
}, { flush: 'pre' })
watch(() => route.name, (name, previous) => {
  if (previous === 'player' && name !== 'player' && isPlayerOpen.value) void playback.stop()
})

// ---------------------------------------------------------------- keyboard

const { isFullscreen, set: setFullscreen, toggle: toggleFullscreen } = useFullscreen()

useHotkeys({
  search() {
    if (isPlayerOpen.value) return false
    topbar.value?.focusSearch()
  },
  escape() {
    // The player decides what Escape does while it is open.
    if (isPlayerOpen.value) return false
    if (isFullscreen.value) return void setFullscreen(false)
    if (route.meta.parent === undefined) return false
    goBack(router)
  },
  // A browser already does this by itself.
  ...(isWeb ? {} : { fullscreen: () => { void toggleFullscreen() } }),
})

// ---------------------------------------------------------------- space taken at the bottom

let observer: ResizeObserver | undefined
onMounted(() => {
  // Notifications stay above the bars.
  observer = new ResizeObserver(([entry]) => {
    document.documentElement.style.setProperty('--inset-bottom', `${entry.contentRect.height}px`)
  })
  if (bottom.value) observer.observe(bottom.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  document.documentElement.style.removeProperty('--inset-bottom')
})
</script>
