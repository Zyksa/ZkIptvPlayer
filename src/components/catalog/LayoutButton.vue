<template>
  <UiIconButton :label="isGrid ? 'Afficher en liste' : 'Afficher en grille'" @click="toggle">
    <component :is="isGrid ? List : LayoutGrid" aria-hidden="true" />
  </UiIconButton>
</template>

<script setup lang="ts">
// Grid or list, one choice for every catalog and for the search.
import { computed, nextTick } from 'vue'
import { LayoutGrid, List } from 'lucide-vue-next'
import { useScrollContainer } from '@/composables/useScrollContainer'
import { usePreferencesStore } from '@/stores/preferences'
import { UiIconButton } from '@/ui'

const preferences = usePreferencesStore()
const container = useScrollContainer()
const isGrid = computed(() => preferences.values.layout === 'grid')

/** The first title on screen stays the first one: the rows are not as high in both layouts. */
async function toggle() {
  const [list] = container.lists
  const position = list?.position()
  preferences.update({ layout: isGrid.value ? 'list' : 'grid' })
  if (!position) return
  await nextTick()
  const top = list.restore({ ...position, offset: 0 })
  if (container.element.value && top !== null) container.element.value.scrollTop = top
}
</script>
