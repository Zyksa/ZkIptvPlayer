import {
  createRouter, createWebHashHistory, type RouteLocationNormalized, type RouteLocationRaw, type RouteRecordRaw, type Router,
} from 'vue-router'
import { forgetTabMemory } from '@/composables/tab-memory'
import type { SectionKind } from '@/contracts'
import { getPlatform } from '@/platform'
import { usePlaybackStore } from '@/stores/playback'
import { useSessionStore } from '@/stores/session'
import { readFavoritesQuery, readSearchQuery, readSeason, readSectionQuery } from './links'

declare module 'vue-router' {
  interface RouteMeta {
    /** Name of the screen, for the window title and for screen readers. */
    title?: string
    /** Can be opened without an account. */
    isPublic?: boolean
    /** Section of the main navigation this screen belongs to. */
    section?: 'home' | SectionKind | 'my-list'
    /** Screen that "Précédent" and Escape lead to when nothing was opened before this one. */
    parent?: string
  }
}

const loadScreens = {
  connect: () => import('@/views/ConnectView.vue'),
  shell: () => import('@/components/shell/AppShell.vue'),
  home: () => import('@/views/HomeView.vue'),
  live: () => import('@/views/LiveView.vue'),
  movies: () => import('@/views/MoviesView.vue'),
  movie: () => import('@/views/MovieView.vue'),
  series: () => import('@/views/SeriesView.vue'),
  seriesDetail: () => import('@/views/SeriesDetailView.vue'),
  search: () => import('@/views/SearchView.vue'),
  myList: () => import('@/views/my-list/MyListLayout.vue'),
  favorites: () => import('@/views/my-list/FavoritesView.vue'),
  folders: () => import('@/views/my-list/FoldersView.vue'),
  folder: () => import('@/views/my-list/FolderView.vue'),
  history: () => import('@/views/my-list/HistoryView.vue'),
  settings: () => import('@/views/SettingsView.vue'),
}

/** Kept apart: only the desktop application has it. */
export const loadPlayer = () => import('@/views/PlayerView.vue')

/**
 * Call it after the first screen, before the catalog is requested: browsers only open six connections
 * to the local server, and a screen asked for during a large download would stay empty until its end.
 */
export function preloadScreens(): void {
  const loaders = [...Object.values(loadScreens), ...(getPlatform().capabilities.inAppPlayer ? [loadPlayer] : [])]
  // A failure here is not one yet: opening the screen will ask again.
  for (const load of loaders) load().catch(() => undefined)
}

const catalogProps = ({ query }: RouteLocationNormalized) => readSectionQuery(query)

const routes: RouteRecordRaw[] = [
  { path: '/connexion', name: 'connect', component: loadScreens.connect, meta: { title: 'Connexion', isPublic: true, parent: 'home' } },
  {
    path: '/',
    component: loadScreens.shell,
    children: [
      { path: '', name: 'home', component: loadScreens.home, meta: { title: 'Accueil', section: 'home' } },
      { path: 'tv', name: 'live', component: loadScreens.live, props: catalogProps, meta: { title: 'TV en direct', section: 'live' } },
      { path: 'films', name: 'movies', component: loadScreens.movies, props: catalogProps, meta: { title: 'Films', section: 'movie' } },
      { path: 'films/:id', name: 'movie', component: loadScreens.movie, props: true, meta: { title: 'Film', section: 'movie', parent: 'movies' } },
      { path: 'series', name: 'series', component: loadScreens.series, props: catalogProps, meta: { title: 'Séries', section: 'series' } },
      {
        path: 'series/:id',
        name: 'series-detail',
        component: loadScreens.seriesDetail,
        props: ({ params, query }) => ({ id: params.id, season: readSeason(query) }),
        meta: { title: 'Série', section: 'series', parent: 'series' },
      },
      {
        path: 'recherche',
        name: 'search',
        component: loadScreens.search,
        props: ({ query }) => readSearchQuery(query),
        meta: { title: 'Recherche', parent: 'home' },
      },
      {
        path: 'ma-liste',
        component: loadScreens.myList,
        redirect: { name: 'favorites' },
        meta: { section: 'my-list' },
        children: [
          { path: 'favoris', name: 'favorites', component: loadScreens.favorites, props: ({ query }) => readFavoritesQuery(query), meta: { title: 'Favoris' } },
          { path: 'dossiers', name: 'folders', component: loadScreens.folders, meta: { title: 'Dossiers' } },
          { path: 'dossiers/:id', name: 'folder', component: loadScreens.folder, props: true, meta: { title: 'Dossier', parent: 'folders' } },
          { path: 'historique', name: 'history', component: loadScreens.history, meta: { title: 'Historique' } },
        ],
      },
      { path: 'reglages', name: 'settings', component: loadScreens.settings, meta: { title: 'Réglages', parent: 'home' } },
      { path: 'lecture', name: 'player', component: loadPlayer, meta: { title: 'Lecture', parent: 'home' } },
    ],
  },
  { path: '/:unknown(.*)*', redirect: { name: 'home' } },
]

/** Address asked for before signing in. It only makes sense for the account it was opened with. */
let intended: { path: string; accountId: string | null } | null = null
/** From a sign-out to the next sign-in, "Précédent" only shows the screens of the account that was closed. */
let hasSignedOut = false

export function createAppRouter(): Router {
  const router = createRouter({ history: createWebHashHistory(), routes })

  router.beforeEach((to) => {
    const session = useSessionStore()
    // The opening screen hides everything until `openFirstScreen`.
    if (session.phase === 'starting') return true
    if (session.phase === 'ready') {
      const hasPlayer = getPlatform().capabilities.inAppPlayer && usePlaybackStore().current !== null
      return to.name !== 'player' || hasPlayer ? true : { name: 'home', replace: true }
    }
    if (to.meta.isPublic) return true
    rememberIntended(to)
    return { name: 'connect', replace: true }
  })

  return router
}

function rememberIntended(to: RouteLocationNormalized) {
  if (hasSignedOut || to.name === 'home' || to.name === 'player') return
  intended = { path: to.fullPath, accountId: useSessionStore().account?.id ?? null }
}

/** To the screen asked for before signing in, or to the home page. */
export async function enterApp(router: Router): Promise<void> {
  const accountId = useSessionStore().account?.id
  const path = intended && (intended.accountId === null || intended.accountId === accountId) ? intended.path : '/'
  intended = null
  hasSignedOut = false
  await router.replace(path)
}

/** Once the session is known: the address in the browser may not be allowed, or no longer make sense. */
export async function openFirstScreen(router: Router): Promise<void> {
  await router.isReady()
  const current = router.currentRoute.value
  if (useSessionStore().phase === 'ready') {
    if (current.name === 'connect' || current.name === 'player') await router.replace({ name: 'home' })
  } else if (!current.meta.isPublic) {
    rememberIntended(current)
    await router.replace({ name: 'connect' })
  }
}

/** The account was closed, by the user or by the provider. `wasOpen`: it was in use, and not only being tried. */
export async function leaveApp(router: Router, wasOpen: boolean): Promise<void> {
  const current = router.currentRoute.value
  if (useSessionStore().account) {
    if (!current.meta.isPublic) rememberIntended(current)
  } else if (wasOpen) {
    // After a sign-out there is no account left: the next one starts from the home page.
    intended = null
    hasSignedOut = true
    forgetTabMemory()
  }
  if (!current.meta.isPublic) await router.replace({ name: 'connect' })
}

/** To another screen in place of this one, which no longer exists. Without a second entry when it was the one before. */
export function leaveFor(router: Router, target: RouteLocationRaw): void {
  const { back } = window.history.state as { back?: string | null }
  if (back === router.resolve(target).fullPath) router.back()
  else void router.replace(target)
}

/** Back to the screen before this one, at the place where it was left. */
export function goBack(router: Router): void {
  if (canGoBack()) router.back()
  else void router.replace({ name: router.currentRoute.value.meta.parent ?? 'home' })
}

/** Whether a screen of the application comes before this one. */
export function canGoBack(): boolean {
  return Boolean((window.history.state as { back?: string | null } | null)?.back)
}
