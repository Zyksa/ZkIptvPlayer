<template>
  <div class="screen home">
    <header class="home-head">
      <h1 class="screen-title">Accueil</h1>
      <nav class="home-counts" aria-label="Votre catalogue">
        <RouterLink v-for="entry in counts" :key="entry.kind" class="home-count" :to="sectionRoute(entry.kind)">
          <strong v-if="entry.count !== undefined">{{ numbers.format(entry.count) }}</strong> <span>{{ entry.label }}</span>
        </RouterLink>
      </nav>
    </header>

    <MediaRail v-if="resumable.length > 0" v-slot="{ item }" title="Reprendre" :items="resumable" :item-key="(entry) => entry.key" :item-width="RAIL_WIDTH.resume" :to="{ name: 'history' }">
      <ResumeCard :entry="item" :to="playedRoute(item)" />
    </MediaRail>

    <MediaRail v-if="favoriteChannels.length > 0" v-slot="{ item }" title="Chaînes favorites" :items="favoriteChannels" :item-key="(media) => media.key" :item-width="RAIL_WIDTH.channel" :to="{ name: 'favorites' }">
      <ChannelCard :item="item" :siblings="channelsOf(favoriteChannels)" />
    </MediaRail>

    <MediaRail v-if="recentChannels.length > 0" v-slot="{ item }" title="Chaînes récentes" :items="recentChannels" :item-key="(media) => media.key" :item-width="RAIL_WIDTH.channel" :to="{ name: 'history' }">
      <ChannelCard :item="item" :siblings="channelsOf(recentChannels)" />
    </MediaRail>

    <template v-for="row in additions" :key="row.kind">
      <MediaRail v-if="row.items.length > 0" v-slot="{ item }" :title="row.title" :items="row.items" :item-key="(entry) => entry.id" :item-width="RAIL_WIDTH.poster" :to="sectionRoute(row.kind, { sort: row.sort })">
        <PosterCard :item="item" :to="detailRoute(item)" :width="136" />
      </MediaRail>
      <section v-else-if="row.isLoading" class="media-rail" aria-busy="true" :aria-label="row.title">
        <div class="media-rail-head"><h2 class="media-rail-title">{{ row.title }}</h2></div>
        <div class="home-skeletons"><UiSkeleton v-for="index in 12" :key="index" shape="poster" /></div>
      </section>
    </template>

    <MediaRail v-if="discovered.length > 0" v-slot="{ item }" title="En direct maintenant" :items="discovered" :item-key="(entry) => entry.id" :item-width="RAIL_WIDTH.channel" :to="sectionRoute('live')">
      <ChannelCard :item="item" :siblings="discovered" />
    </MediaRail>

    <UiState
      v-if="failure"
      kind="error"
      :title="failure.title"
      :message="errorMessage(failure.error)"
      :retrying="isUpdating"
      @retry="update"
    />
    <UiState
      v-else-if="isEmpty"
      kind="empty"
      title="Votre abonnement ne contient rien pour l'instant"
      message="Votre fournisseur n'a envoyé ni chaîne, ni film, ni série. Actualisez le catalogue, ou contactez-le."
    >
      <template #actions><UiButton :loading="isUpdating" @click="update">{{ isUpdating ? 'Actualisation…' : 'Actualiser le catalogue' }}</UiButton></template>
    </UiState>

    <MediaRail v-if="library.folders.length > 0" v-slot="{ item }" title="Mes dossiers" :items="library.folders" :item-key="(folder) => folder.id" :item-width="FOLDER_WIDTH" :to="{ name: 'folders' }">
      <FolderCard :folder="item" />
    </MediaRail>

    <footer class="home-foot">
      <span>ZkPlayer {{ version }}</span>
      <a :href="AUTHOR_SITE" target="_blank" rel="noopener noreferrer" @click.prevent="getPlatform().openExternal(AUTHOR_SITE)">Développé par Zyksa</a>
    </footer>
  </div>
</template>

<script setup lang="ts">
// First screen: something to watch at once, for someone who comes back as well as for a new user.
import '@/components/library/library.css'
import '@/components/media/media.css'
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import FolderCard from '@/components/library/FolderCard.vue'
import { playedRoute, useAvailability } from '@/components/library/use-availability'
import { ChannelCard, MediaRail, PosterCard, RAIL_WIDTH, ResumeCard } from '@/components/media'
import { useCatalogUpdate } from '@/components/shell/catalog-update'
import { useScrollMemory } from '@/composables/useScrollMemory'
import type { CatalogItem, SectionKind, SortOption } from '@/contracts'
import { errorMessage } from '@/domain/messages'
import { isHidden } from '@/domain/search'
import { getPlatform } from '@/platform'
import { detailRoute, sectionRoute } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'
import { UiButton, UiSkeleton, UiState } from '@/ui'

const RAIL_LENGTH = 24
const FOLDER_WIDTH = 15
const AUTHOR_SITE = 'https://zyksa.dev'
const SECTIONS: readonly { kind: SectionKind; one: string; many: string }[] = [
  { kind: 'live', one: 'chaîne', many: 'chaînes' },
  { kind: 'movie', one: 'film', many: 'films' },
  { kind: 'series', one: 'série', many: 'séries' },
]

const version = __APP_VERSION__
const catalog = useCatalogStore()
const library = useLibraryStore()
const history = useHistoryStore()
const { isMissing, channelsOf } = useAvailability()
const { isUpdating, update } = useCatalogUpdate()
const numbers = new Intl.NumberFormat('fr-FR')

/** Without a number as long as it is not known: a zero would say "empty". */
const counts = computed(() => SECTIONS.map(({ kind, one, many }) => {
  const count = catalog.sections[kind].data?.items.length
  return { kind, count, label: count === undefined || count > 1 ? many : one }
}))

// What the provider removed stays in "Ma liste": here every card has to start something.
const resumable = computed(() => history.resumable.filter(({ media }) => !isMissing(media)).slice(0, RAIL_LENGTH))
const favoriteChannels = computed(() =>
  library.favorites.filter((media) => media.kind === 'live' && !isMissing(media)).slice(0, RAIL_LENGTH))
const recentChannels = computed(() =>
  history.recentChannels.map(({ media }) => media).filter((media) => !isMissing(media)).slice(0, RAIL_LENGTH))

/** The first ones in the order of the provider, hidden folders left out. */
function firstOf(kind: SectionKind): CatalogItem[] {
  const hidden = new Set(library.hiddenCategories[kind])
  const first: CatalogItem[] = []
  for (const item of catalog.sections[kind].data?.items ?? []) {
    if (hidden.size > 0 && isHidden(item, hidden)) continue
    first.push(item)
    if (first.length === RAIL_LENGTH) break
  }
  return first
}

const additions = computed(() => (['movie', 'series'] as const).map((kind) => {
  // A playlist has no dates. While loading, the row has the title it will most likely keep.
  const isDated = !catalog.sections[kind].data?.items.length || catalog.sections[kind].data.items.some(({ addedAt }) => addedAt !== undefined)
  const names = kind === 'movie' ? ['Films ajoutés récemment', 'Films'] : ['Séries ajoutées récemment', 'Séries']
  return {
    kind,
    items: isDated ? catalog.list(kind, null, 'recent').slice(0, RAIL_LENGTH) : firstOf(kind),
    title: isDated ? names[0] : names[1],
    sort: isDated ? 'recent' as SortOption : undefined,
    isLoading: ['idle', 'loading'].includes(catalog.sections[kind].status),
  }
}))

/** Until the user has channels of their own. */
const discovered = computed(() => (favoriteChannels.value.length > 0 || recentChannels.value.length > 0 ? [] : firstOf('live')))

const isEmpty = computed(() => SECTIONS.every(({ kind }) => catalog.sections[kind].data?.items.length === 0))
/** Only what leaves a hole on this page. An old catalog that could not be updated has its own banner. */
const failure = computed(() => {
  const failed = SECTIONS.filter(({ kind }) => catalog.sections[kind].status === 'error' && !catalog.sections[kind].data)
  if (failed.length === 0) return null
  return {
    title: failed.length === SECTIONS.length ? 'Impossible de charger votre catalogue' : `Impossible de charger les ${failed.map(({ many }) => many).join(' et les ')}`,
    error: catalog.sections[failed[0].kind].error,
  }
})

useScrollMemory('accueil')
</script>
