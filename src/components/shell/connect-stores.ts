import { watch } from 'vue'
import type { PlaybackSources, SectionKind } from '@/contracts'
import { closeAccountData, openAccountData } from '@/stores/account-data'
import { configureCatalog, useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { configurePlayback } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { restorePosters } from '@/stores/restore-posters'

const SECTIONS: readonly SectionKind[] = ['live', 'movie', 'series']

/**
 * Lets the stores read from each other without importing each other. Once, in the root component,
 * before the session starts.
 */
export function connectStores(): void {
  const catalog = useCatalogStore()
  const library = useLibraryStore()
  const history = useHistoryStore()
  const preferences = usePreferencesStore()

  configureCatalog({
    hiddenCategories: () => library.hiddenCategories,
    favoriteKeys: () => library.favorites.map(({ key }) => key),
    showEpg: () => preferences.values.showEpg,
  })
  const sources: PlaybackSources = { itemById: catalog.itemById, seriesDetail: (id) => catalog.seriesDetail(id) }
  configurePlayback(sources)

  // Not `flush: 'sync'`: editing a connection closes the account and opens it again at once, and
  // whatever is playing must not notice.
  watch(() => catalog.account, (account) => {
    if (account) openAccountData(account)
    else closeAccountData()
  })

  watch(() => (catalog.sections.series.status === 'ready' ? catalog.account?.id : undefined), (accountId) => {
    if (accountId) void history.completeFromCatalog(sources)
  })
  watch(SECTIONS.map((kind) => () => catalog.sections[kind].data), restorePosters)
}
