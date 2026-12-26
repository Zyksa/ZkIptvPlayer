<template>
  <section class="player-channels" aria-labelledby="player-channels-title">
    <div class="player-channels-header">
      <h2 id="player-channels-title" class="player-channels-title" :title="folder.name">{{ folder.name }}</h2>
      <UiIconButton label="Fermer la liste" @click="emit('close')"><X aria-hidden="true" /></UiIconButton>
    </div>
    <div ref="scroller" class="player-channels-list" @click="onClick">
      <VirtualCollection ref="collection" :items="channels" :item-key="(item) => item.id" label="Chaînes du dossier" :sizing="MEDIA_LIST">
        <template #default="{ item }">
          <div class="player-channel" :aria-current="item.id === currentId || undefined">
            <ChannelRow :item="item" :siblings="channels" />
          </div>
        </template>
      </VirtualCollection>
    </div>
  </section>
</template>

<script setup lang="ts">
// Channels of the folder being watched, beside the picture.
import { computed, onMounted, useTemplateRef } from 'vue'
import { X } from 'lucide-vue-next'
import type { CatalogItem } from '@/contracts'
import { ChannelRow, MEDIA_LIST, VirtualCollection } from '@/components/media'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { useCatalogStore } from '@/stores/catalog'
import { usePreferencesStore } from '@/stores/preferences'
import { UiIconButton } from '@/ui'

const props = defineProps<{ folder: { id: string; name: string }; currentId: string }>()
const emit = defineEmits<{ close: [] }>()

const catalog = useCatalogStore()
const preferences = usePreferencesStore()
provideScrollContainer(useTemplateRef<HTMLElement>('scroller'))

const channels = computed<readonly CatalogItem[]>(() => catalog.list('live', props.folder.id, preferences.values.sort.live))

const collection = useTemplateRef<{ focusItem(index: number): Promise<void> }>('collection')
// A frame later, once the list knows its height.
onMounted(() => requestAnimationFrame(() => {
  void collection.value?.focusItem(Math.max(0, channels.value.findIndex(({ id }) => id === props.currentId)))
}))

/** Once a channel is chosen, the picture matters more than the list. */
function onClick(event: MouseEvent) {
  if ((event.target as Element).closest('.media-main')) emit('close')
}
</script>
