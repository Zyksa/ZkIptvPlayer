<template>
  <div>
    <h1 v-if="text" class="sr-only">Recherche</h1>
    <div v-if="scope || text" class="catalog-bar">
      <button v-if="scope" type="button" class="search-scope" title="Chercher dans tout le catalogue" @click="widen">
        <bdi>Dans {{ scopeName ?? 'ce dossier' }}</bdi>
        <span class="sr-only">(chercher dans tout le catalogue)</span>
        <X aria-hidden="true" />
      </button>
      <UiTabs v-else v-model="tab" class="search-tabs" label="Résultats par type" :tabs="tabs" />
      <div v-if="tab !== 'folders' && titlesInTab > 0" class="catalog-tools">
        <SortMenu v-model="order" :options="orders" />
        <LayoutButton v-if="listed" />
      </div>
    </div>

    <div v-if="!text" class="search-start">
      <h1 class="screen-title">Recherche</h1>
      <p class="mt-2 text-muted">Tapez un titre, une chaîne ou un dossier. Un mot du titre suffit, avec ou sans accents.</p>
    </div>

    <!-- The arrow and Enter keys of the search field lead to the first result in here. -->
    <div v-else data-search-results class="search-body" :role="scope ? undefined : 'tabpanel'" :aria-label="scope ? undefined : 'Résultats'" :aria-busy="isSlow || undefined">
      <!-- Always there, so that a slow search changes the words without moving the results. -->
      <p class="search-note" :class="{ 'sr-only': isEmpty && !isSlow }" role="status">{{ note }}</p>
      <template v-if="shown">
        <UiState
          v-if="failedKinds.length > 0"
          kind="error"
          compact
          :title="`Le chargement ${failedKinds.join(' et ')} a échoué. Ces résultats sont incomplets.`"
          :retrying="isAsked"
          @retry="update"
        />
        <UiState v-if="isEmpty && isCatalogLoading" kind="loading" title="Votre catalogue se charge" message="Les résultats s'afficheront dès qu'il sera prêt." />
        <UiState v-else-if="isEmpty" kind="empty" :title="empty.title" :message="empty.message">
          <template #actions>
            <UiButton v-if="empty.others > 0" variant="primary" @click="widen">{{ empty.action }}</UiButton>
            <UiButton v-if="scope && scopeName" :to="sectionRoute(scope.kind, { folder: scope.categoryId })">Voir {{ scopeName }}</UiButton>
            <template v-else-if="empty.others === 0">
              <UiButton v-for="kind in KINDS" :key="kind" :to="sectionRoute(kind)">Voir {{ KIND_TEXT[kind].browse }}</UiButton>
            </template>
          </template>
        </UiState>
        <VirtualCollection
          v-else-if="tab === 'folders'"
          v-slot="{ item }"
          class="scroll-mt-toolbar"
          :items="folders"
          :item-key="folderKey"
          :sizing="isNarrow ? FOLDER_LIST : FOLDER_GRID"
          label="Dossiers"
        >
          <FolderLink :found="item" />
        </VirtualCollection>
        <MediaItems
          v-else-if="listed"
          :kind="listed"
          :items="shown.result.items[listed]"
          :has-more="shown.result.items[listed].length < shown.result.counts[listed]"
          @more="loadMore"
        />
        <SearchGroups v-else :shown="shown" :folders="folders" :sort="sorted" @more="loadMore" />
      </template>
      <UiState v-else-if="error" kind="error" title="La recherche n'a pas abouti" :message="errorMessage(error)" @retry="retry" />
    </div>
  </div>
</template>

<script setup lang="ts">
// The field is in the top bar and only writes the address: this screen reads it, and changes nothing elsewhere.
import '@/components/catalog/catalog.css'
import { computed, nextTick, watch } from 'vue'
import { useRouter } from 'vue-router'
import { X } from 'lucide-vue-next'
import type { SectionKind, SortOption } from '@/contracts'
import FolderLink from '@/components/catalog/FolderLink.vue'
import LayoutButton from '@/components/catalog/LayoutButton.vue'
import MediaItems from '@/components/catalog/MediaItems.vue'
import SearchGroups from '@/components/catalog/SearchGroups.vue'
import SortMenu from '@/components/catalog/SortMenu.vue'
import { findOwnFolders, folderKey, type FoundFolder } from '@/components/catalog/found-folders'
import { KIND_TEXT, countOf, quoted, sortsOf } from '@/components/catalog/texts'
import { useCatalogSearch, type SearchScope } from '@/components/catalog/use-catalog-search'
import { VirtualCollection, type CollectionSizing } from '@/components/media'
import { useCatalogUpdate } from '@/components/shell/catalog-update'
import { resultFocus } from '@/components/shell/result-focus'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { errorMessage } from '@/domain/messages'
import { searchRoute, sectionRoute, type SearchType } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiState, UiTabs, type TabItem } from '@/ui'

const props = defineProps<{
  /** Already delayed while typing. */
  text: string
  /** Tab, from `?type=`. Undefined: "Tout". */
  type?: SearchType
  /** Folder the search is limited to, from `?dans=`, within the section given by `type`. */
  folder?: string
  /** Order of the titles, from `?tri=`. Undefined: the closest first. */
  sort?: SortOption
}>()

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const FOLDER_GRID: CollectionSizing = { minWidth: 15, maxWidth: 20, gap: 0.875, rowGap: 0.5, height: () => 3, skeleton: 'block' }
/** Two columns on a phone would leave no room for the names. */
const FOLDER_LIST: CollectionSizing = { ...FOLDER_GRID, minWidth: undefined }
const RESULTS = { one: 'résultat', many: 'résultats' }
const FOLDERS = { one: 'dossier', many: 'dossiers' }

const router = useRouter()
const catalog = useCatalogStore()
const library = useLibraryStore()
const isNarrow = useMediaQuery('(max-width: 639px)')
const { isAsked, update } = useCatalogUpdate()

// ---------------------------------------------------------------- what is asked

const section = computed(() => (props.type === 'folders' ? undefined : props.type))
const scopeName = computed(() => section.value && catalog.sections[section.value].data?.categories.find(({ id }) => id === props.folder)?.name)
/** A folder that the provider removed no longer limits anything. */
const scope = computed<SearchScope | null>(() => {
  const kind = section.value
  if (!kind || props.folder === undefined || (catalog.sections[kind].data && !scopeName.value)) return null
  return { kind, categoryId: props.folder }
})

/** Kept with this search only: the next one starts again with the closest titles. */
const orders = computed(() => ['relevance' as const, ...sortsOf(section.value ? [section.value] : KINDS, catalog.hasRatings)])
const sorted = computed(() => orders.value.find((order): order is SortOption => order !== 'relevance' && order === props.sort))
const order = computed({
  get: () => sorted.value ?? 'relevance',
  set: (next) => {
    void router.replace(searchRoute(props.text, { type: props.type, folder: props.folder, sort: next === 'relevance' ? undefined : next }))
  },
})

const { shown, error, isSlow, loadMore, retry } = useCatalogSearch(() => props.text, () => scope.value, () => sorted.value)

const tab = computed({
  get: () => props.type ?? 'all',
  set: (id) => { void router.replace(searchRoute(props.text, { type: id === 'all' ? undefined : id as SearchType, sort: props.sort })) },
})

const widen = () => router.replace(searchRoute(props.text, { sort: props.sort }))

// The down arrow was pressed in the search field: it leads to the results of the whole text, not to the ones before.
watch([shown, resultFocus.awaited], async ([next, awaited]) => {
  if (!next || awaited === null || next.result.text !== awaited) return
  await nextTick()
  resultFocus.arrive()
}, { flush: 'post' })

// ---------------------------------------------------------------- what is found

const result = computed(() => shown.value?.result)
/** Kind listed alone. */
const listed = computed(() => section.value)
const titles = computed(() => (result.value ? KINDS.reduce((sum, kind) => sum + result.value!.counts[kind], 0) : 0))
const folders = computed<FoundFolder[]>(() => {
  if (!shown.value || shown.value.scope) return []
  const { text, categories } = shown.value.result
  return [...findOwnFolders(library.folders, text), ...categories]
})
const everything = computed(() => titles.value + folders.value.length)
const titlesInTab = computed(() => (section.value ? result.value?.counts[section.value] ?? 0 : titles.value))
const inTab = computed(() => {
  if (tab.value === 'all') return everything.value
  return section.value ? titlesInTab.value : folders.value.length
})
const isEmpty = computed(() => !!result.value && inTab.value === 0)

const tabs = computed<TabItem[]>(() => [
  { id: 'all', label: 'Tout' },
  // No zero for a section that is not there: nothing was searched in it.
  ...KINDS.map((kind) => ({ id: kind, label: KIND_TEXT[kind].group, count: catalog.sections[kind].data ? result.value?.counts[kind] : undefined })),
  { id: 'folders', label: 'Dossiers', count: folders.value.length > 0 || KINDS.some((kind) => catalog.sections[kind].data) ? result.value && folders.value.length : undefined },
])

const note = computed(() => {
  if (isSlow.value) return `Recherche de ${quoted(props.text)} en cours…`
  if (!result.value) return ''
  if (isEmpty.value) return isCatalogLoading.value ? '' : empty.value.title
  const asked = quoted(result.value.text)
  // A folder with that very name is an answer: the titles listed with it are a bonus.
  if (result.value.approximate && (listed.value || (tab.value === 'all' && folders.value.length === 0))) return `Aucun titre exact pour ${asked}. Voici les plus proches.`
  return `${countOf(inTab.value, listed.value ? KIND_TEXT[listed.value] : tab.value === 'folders' ? FOLDERS : RESULTS)} pour ${asked}`
})

const empty = computed(() => {
  const asked = quoted(result.value?.text ?? '')
  const hint = "Vérifiez l'orthographe, ou essayez un seul mot du titre. Les noms d'acteurs ne sont pas reconnus."
  if (shown.value?.scope) {
    const others = shown.value.elsewhere
    const title = `Aucun résultat pour ${asked} dans ${scopeName.value ?? 'ce dossier'}`
    return { title, message: others > 0 ? undefined : hint, others, action: `Voir ${countOf(others, RESULTS)} ailleurs` }
  }
  const others = everything.value
  const what = listed.value ? KIND_TEXT[listed.value].none : tab.value === 'folders' ? 'Aucun dossier' : 'Aucun résultat'
  return { title: `${what} pour ${asked}`, message: others > 0 ? undefined : hint, others, action: `Voir ${countOf(others, RESULTS)} ailleurs` }
})

// ---------------------------------------------------------------- what is missing

const isCatalogLoading = computed(() => KINDS.some((kind) => !catalog.sections[kind].data && catalog.sections[kind].status !== 'error'))
const failedKinds = computed(() => KINDS.filter((kind) => !catalog.sections[kind].data && catalog.sections[kind].status === 'error').map((kind) => KIND_TEXT[kind].of))

useScrollMemory(() => `recherche?q=${props.text}&type=${props.type ?? ''}&dans=${props.folder ?? ''}&tri=${sorted.value ?? ''}`)
</script>
