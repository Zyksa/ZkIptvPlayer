<template>
  <div class="media-demo-list grid grid-cols-[minmax(0,1fr)] gap-8">
    <h1 class="text-title font-bold">Cartes</h1>
    <MediaRail v-if="history.resumable.length > 0" v-slot="{ item }" title="Reprendre" :items="history.resumable" :item-key="(entry) => entry.key" :item-width="RAIL_WIDTH.resume">
      <ResumeCard :entry="item" to="/fiche/reprise" />
    </MediaRail>
    <MediaRail v-slot="{ item }" title="Chaînes favorites" :items="channels" :item-key="(entry) => entry.id" :item-width="RAIL_WIDTH.channel" to="/tv">
      <ChannelCard :item="item" :siblings="channels" />
    </MediaRail>
    <MediaRail v-slot="{ item }" title="Films ajoutés récemment" :items="films" :item-key="(entry) => entry.id" :item-width="RAIL_WIDTH.poster" to="/films">
      <PosterCard :item="item" :to="`/fiche/${item.id}`" />
    </MediaRail>
    <section aria-labelledby="demo-fallback">
      <h2 id="demo-fallback" class="mb-3 text-title font-bold">Affiches absentes</h2>
      <ul class="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3">
        <li v-for="item in fallbacks" :key="item.id"><PosterCard :item="item" :to="`/fiche/${item.id}`" /></li>
      </ul>
    </section>
    <section aria-labelledby="demo-episodes">
      <h2 id="demo-episodes" class="mb-3 text-title font-bold">Épisodes</h2>
      <VirtualCollection v-slot="{ item }" :items="EPISODES" :item-key="(entry) => entry.id" label="Épisodes de la saison 1" :sizing="MEDIA_LIST">
        <EpisodeRow :episode="item" :series="series" :is-last="item.id === '3'" />
      </VirtualCollection>
    </section>
    <section aria-labelledby="demo-mixed">
      <h2 id="demo-mixed" class="mb-3 text-title font-bold">Dossier mélangé</h2>
      <ul class="grid gap-0.5">
        <li v-for="media in mixed" :key="media.key">
          <ChannelRow v-if="media.kind === 'live'" :item="media" />
          <PosterRow v-else :item="media" to="/fiche/melange" show-kind>
            <template #actions><UiIconButton label="Retirer du dossier"><X aria-hidden="true" /></UiIconButton></template>
          </PosterRow>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { episodeToSavedMedia, toSavedMedia } from '@/domain/media'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { UiIconButton } from '@/ui'
import {
  ChannelCard, ChannelRow, EpisodeRow, MEDIA_LIST, MediaRail, PosterCard, PosterRow, RAIL_WIDTH, ResumeCard, VirtualCollection,
} from '..'
import { EPISODES } from './data'

const history = useHistoryStore()
const { sections } = useCatalogStore()
const films = sections.movie.data!.items.slice(0, 20)
const channels = sections.live.data!.items.slice(0, 20)
const series = sections.series.data!.items[0]
const fallbacks = sections.movie.data!.items.slice(0, 24).map((item) => ({ ...item, poster: undefined }))
const mixed = [
  toSavedMedia(films[0]), toSavedMedia(channels[3]), toSavedMedia(series),
  episodeToSavedMedia(series, EPISODES[1]), toSavedMedia(films[3]),
]
useScrollMemory('cartes')
</script>
