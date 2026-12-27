<template>
  <div class="shell">
    <a class="ui-skip-link" href="#main" @click.prevent="main?.focus()">Aller au contenu</a>
    <div class="shell-row">
      <aside v-if="!isNarrow" class="shell-side" aria-label="Navigation et compte">
        <p class="shell-name"><img src="/logo.svg" alt="" width="28" height="28"><span>ZkPlayer</span></p>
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
      <PlaybackBar />
      <MainNav v-if="isNarrow" tabs />
    </div>
    <p class="sr-only" role="status">{{ announced }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { useFullscreen } from '@/composables/useFullscreen'
import { useHotkeys } from '@/composables/useHotkeys'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { screenTitle } from '@/composables/usePageTitle'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { goBack } from '@/router'
import { provideScreenRoute } from '@/router/screen-route'
import AccountMenu from './AccountMenu.vue'
import GlobalBanner from './GlobalBanner.vue'
import MainNav from './MainNav.vue'
import PlaybackBar from './PlaybackBar.vue'
import TopBar from './TopBar.vue'

const router = useRouter()
const route = useRoute()
const isNarrow = useMediaQuery('(max-width: 639px)')

const main = useTemplateRef('main')
const topbar = useTemplateRef('topbar')
const bottom = useTemplateRef('bottom')
provideScrollContainer(main)

// ---------------------------------------------------------------- screens

const screen = provideScreenRoute()
/** Two films are two screens, each with its own scroll position. A folder or a sort order is not another screen. */
const screenKey = computed(() => {
  const { matched, params } = screen.value
  return `${matched[1]?.path}|${matched.length > 2 ? '' : Object.values(params).join('/')}`
})

const title = computed(() => screenTitle.value ?? screen.value.meta.title)
watch(title, (next) => { document.title = next ? `${next} - ZkPlayer` : 'ZkPlayer' }, { immediate: true })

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

// ---------------------------------------------------------------- keyboard

const { isFullscreen, set: setFullscreen } = useFullscreen()

useHotkeys({
  search() {
    topbar.value?.focusSearch()
  },
  escape() {
    if (isFullscreen.value) return void setFullscreen(false)
    if (route.meta.parent === undefined) return false
    goBack(router)
  },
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
