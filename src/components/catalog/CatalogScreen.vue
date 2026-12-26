<template>
  <div class="catalog">
    <header class="catalog-bar">
      <h1 class="catalog-title">{{ text.title }}</h1>
      <p v-if="data" class="catalog-shown">
        <bdi v-if="folderName" class="catalog-folder-name" :title="folderName">{{ folderName }}</bdi>
        <span class="catalog-count">{{ formatCount(items.length) }}<span class="sr-only">{{ ` ${items.length > 1 ? text.many : text.one}` }}</span></span>
      </p>
      <CategoryPicker v-if="hasFolders && !isWide" v-model="folder" class="catalog-folder-menu" variant="menu" :kind="kind" />
      <div class="catalog-tools">
        <UiMenu label="Trier" :items="sortItems" align="end" @select="setSort">
          <template #trigger="{ props: trigger }">
            <UiButton v-bind="trigger" class="catalog-sort" variant="quiet" title="Trier">
              <template #icon><ArrowUpDown aria-hidden="true" /></template>
              <span class="sr-only">Trier : </span><span class="catalog-sort-label">{{ SORT_LABEL[sort] }}</span>
            </UiButton>
          </template>
        </UiMenu>
        <LayoutButton />
      </div>
    </header>
    <p class="sr-only" role="status">{{ announced }}</p>

    <div class="catalog-body" :data-folders="isWide && (hasFolders || isLoading) ? '' : undefined">
      <div v-if="isWide && (hasFolders || isLoading)" class="catalog-folders">
        <CategoryPicker v-if="hasFolders" v-model="folder" :kind="kind" />
        <div v-else class="catalog-folders-loading"><UiSkeleton v-for="index in 10" :key="index" class="h-10" /></div>
      </div>
      <div class="catalog-list">
        <UiState
          v-if="data && section.error && !session.error"
          kind="error"
          compact
          :title="`L'actualisation ${text.of} a échoué. Liste du ${formatMoment(data.fetchedAt)}.`"
          :retrying="isAsked || section.refreshing"
          @retry="update"
        />
        <UiState
          v-if="!data && section.status === 'error'"
          :kind="isOffline ? 'offline' : 'error'"
          :title="`Impossible de charger ${text.browse}`"
          :message="errorMessage(section.error)"
          :retrying="isAsked"
          @retry="retry"
        />
        <UiState v-else-if="isEmpty" kind="empty" :title="empty.title" :message="empty.message">
          <template #actions>
            <UiButton v-if="folder !== null" @click="showAll">Voir {{ text.all }}</UiButton>
            <UiButton v-else-if="total === 0" :loading="isAsked" @click="update">{{ isAsked ? 'Actualisation…' : 'Actualiser le catalogue' }}</UiButton>
          </template>
        </UiState>
        <MediaItems v-else :kind="kind" :items="items" :loading="isLoading" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// TV, films and series. The folder and the sort order live in the address; the sort order is also
// remembered for each kind, and the layout for all of them.
import './catalog.css'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ArrowUpDown } from 'lucide-vue-next'
import type { SectionKind, SortOption } from '@/contracts'
import { CategoryPicker } from '@/components/media'
import { formatMoment, useCatalogUpdate } from '@/components/shell/catalog-update'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { useScrollContainer } from '@/composables/useScrollContainer'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { errorMessage } from '@/domain/messages'
import { SECTION_ROUTES, sectionRoute } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiMenu, UiSkeleton, UiState, useToast, type MenuItem } from '@/ui'
import LayoutButton from './LayoutButton.vue'
import MediaItems from './MediaItems.vue'
import { KIND_TEXT, countOf, formatCount } from './texts'

const props = defineProps<{
  kind: SectionKind
  /** From `?dossier=`. Undefined: every folder. */
  folder?: string
  /** From `?tri=`. Undefined: the order kept in the preferences. */
  sort?: SortOption
}>()

const router = useRouter()
const catalog = useCatalogStore()
const preferences = usePreferencesStore()
const session = useSessionStore()
const toast = useToast()
const container = useScrollContainer()
const { isAsked, update } = useCatalogUpdate()
const isWide = useMediaQuery('(min-width: 1100px)')

const text = computed(() => KIND_TEXT[props.kind])
const section = computed(() => catalog.sections[props.kind])
const data = computed(() => section.value.data)

// ---------------------------------------------------------------- sort

const SORT_LABEL: Record<SortOption, string> = { name_asc: 'Nom A-Z', name_desc: 'Nom Z-A', recent: 'Ajouts récents', rating: 'Note' }
// Channels have no rating.
const sorts = computed<SortOption[]>(() => ['name_asc', 'name_desc', 'recent', ...(props.kind === 'live' ? [] : ['rating' as const])])
const sort = computed<SortOption>(() =>
  [props.sort, preferences.values.sort[props.kind]].find((wanted) => wanted && sorts.value.includes(wanted)) ?? 'name_asc')
const sortItems = computed<MenuItem[]>(() => sorts.value.map((id) => ({ id, label: SORT_LABEL[id], kind: 'radio', checked: id === sort.value })))

function setSort(id: string) {
  const next = sorts.value.find((option) => option === id)
  if (!next) return
  preferences.setSort(props.kind, next)
  void router.replace(sectionRoute(props.kind, { folder: props.folder, sort: next }))
}

// ---------------------------------------------------------------- folder

const hasFolders = computed(() => !!data.value && data.value.categories.length > 0)
const folder = computed({
  get: () => props.folder ?? null,
  set: (id) => { void router.replace(sectionRoute(props.kind, { folder: id ?? undefined, sort: props.sort })) },
})
const folderName = computed(() => data.value?.categories.find(({ id }) => id === props.folder)?.name)

/** The address can name a folder that the provider removed. The catalog being downloaded may still bring it. */
const isUnknownFolder = computed(() => !!data.value && props.folder !== undefined && folderName.value === undefined)
watch(() => isUnknownFolder.value && !section.value.refreshing && router.currentRoute.value.name === SECTION_ROUTES[props.kind], (isGone) => {
  if (!isGone) return
  folder.value = null
  toast.show({ message: `Ce dossier n'existe plus. Voici ${text.value.all}.` })
}, { immediate: true })

// ---------------------------------------------------------------- list

const items = computed(() => catalog.list(props.kind, folder.value, sort.value))
const total = computed(() => data.value?.items.length ?? 0)
const isLoading = computed(() => (data.value ? isUnknownFolder.value : section.value.status !== 'error'))
const isEmpty = computed(() => !!data.value && !isLoading.value && items.value.length === 0)
const isOffline = computed(() => section.value.error?.code === 'unreachable' || section.value.error?.code === 'timeout')

const empty = computed(() => {
  if (folder.value !== null) return { title: 'Ce dossier est vide', message: 'Votre fournisseur ne propose rien ici pour le moment.' }
  if (total.value > 0) return { title: 'Tous vos dossiers sont masqués', message: 'Réaffichez-en un depuis le bas de la liste des dossiers.' }
  return { title: `${text.value.none} dans votre abonnement`, message: "Votre fournisseur n'en propose pas, ou pas encore." }
})

// The button that was pressed goes away with its message.
const focusScreen = () => container.element.value?.focus({ preventScroll: true })

function showAll() {
  focusScreen()
  folder.value = null
}

function retry() {
  focusScreen()
  void update()
}

/** The title of the screen is announced by the shell when it opens: only what changes next is said here. */
const announced = ref('')
watch([folderName, () => items.value.length, () => !!data.value], () => {
  announced.value = data.value ? `${folderName.value ?? 'Tous les dossiers'}, ${countOf(items.value.length, text.value)}` : ''
})

useScrollMemory(() => `${SECTION_ROUTES[props.kind]}?dossier=${props.folder ?? ''}&tri=${sort.value}`)
</script>
