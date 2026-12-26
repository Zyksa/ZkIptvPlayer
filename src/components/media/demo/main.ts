import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import '@/styles/index.css'
import './demo.css'
import { openAccountData } from '@/stores/account-data'
import { configureCatalog, useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { configurePlayback } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { getStorage } from '@/storage'
import { episodeToSavedMedia, toSavedMedia } from '@/domain/media'
import Demo from './Demo.vue'
import DemoCards from './DemoCards.vue'
import DemoCatalog from './DemoCatalog.vue'
import DemoLists from './DemoLists.vue'
import DemoPage from './DemoPage.vue'
import { EPISODES, section } from './data'

const query = new URLSearchParams(location.search)
const provider = query.get('provider') ?? 'http://127.0.0.1:9'
const count = Number(query.get('count') ?? 200_000)
if (query.has('large')) document.documentElement.dataset.scale = 'large'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: DemoCards },
    { path: '/listes', component: DemoLists },
    { path: '/fiche/:id', component: DemoPage },
    { path: '/:kind(films|series|tv)', component: DemoCatalog, props: true },
  ],
})

const app = createApp(Demo).use(createPinia()).use(router)

const { storage } = getStorage()
const account = storage.listAccounts()[0]
  ?? storage.saveAccount({ kind: 'xtream', server: provider, username: 'demo', password: 'zk-secret' }, { remember: false })
openAccountData(account)

const catalog = useCatalogStore()
const library = useLibraryStore()
const history = useHistoryStore()
catalog.account = account
for (const data of [section('movie', count, 40, provider), section('live', count, 12, provider), section('series', 5_000, 300, provider)]) {
  Object.assign(catalog.sections[data.kind], { status: 'ready', data })
}
configureCatalog({
  hiddenCategories: () => library.hiddenCategories,
  favoriteKeys: () => library.favorites.map(({ key }) => key),
  showEpg: () => usePreferencesStore().values.showEpg,
})
configurePlayback({ itemById: catalog.itemById, seriesDetail: async () => ({ seasons: [{ number: 1, episodes: EPISODES }] }) })

if (history.entries.length === 0) {
  const films = catalog.sections.movie.data!.items
  const series = catalog.sections.series.data!.items
  for (const [index, ratio] of [[7, 0.97], [6, 0.12], [3, 0.8], [0, 0.4]]) {
    history.recordStart(toSavedMedia(films[index]))
    history.recordProgress(toSavedMedia(films[index]), 7_200 * ratio, 7_200)
  }
  for (const [index, ratio] of [[0, 0.98], [2, 0.5]]) {
    history.recordStart(episodeToSavedMedia(series[0], EPISODES[index]))
    history.recordProgress(episodeToSavedMedia(series[0], EPISODES[index]), 2_700 * ratio, 2_700)
  }
  history.recordStart(episodeToSavedMedia(series[3], EPISODES[1]))
}

app.mount('#app')
