<template>
  <nav
    v-if="variant === 'column'"
    class="category-column"
    aria-label="Dossiers"
    :style="{ height: `calc(${pageHeight}px - var(--toolbar-height))` }"
  >
    <CategoryList v-model="model" :kind="kind" />
  </nav>
  <div v-else class="category-menu">
    <UiButton class="category-menu-button" aria-haspopup="dialog" :title="current" @click="isOpen = true">
      <span class="category-menu-label"><span class="sr-only">Dossier : </span>{{ current }}</span>
      <ChevronDown aria-hidden="true" />
    </UiButton>
    <UiDialog v-model:open="isOpen" title="Dossiers" size="sm">
      <CategoryList v-model="model" class="category-dialog-list" :kind="kind" @chosen="isOpen = false" />
    </UiDialog>
  </div>
</template>

<script setup lang="ts">
// Folders of the provider. Place `column` beside the list on wide windows, `menu` in the toolbar on the others.
import './media.css'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronDown } from 'lucide-vue-next'
import type { SectionKind } from '@/contracts'
import { useScrollContainer } from '@/composables/useScrollContainer'
import { useCatalogStore } from '@/stores/catalog'
import { UiButton, UiDialog } from '@/ui'
import CategoryList from './CategoryList.vue'

const props = withDefaults(defineProps<{
  kind: SectionKind
  /**
   * column: stays under the toolbar while the page scrolls, down to the bottom of the screen.
   * menu: a button that opens the same list in a dialog.
   */
  variant?: 'column' | 'menu'
}>(), { variant: 'column' })

/** Id of the chosen folder, null for "Tous". */
const model = defineModel<string | null>({ required: true })

const catalog = useCatalogStore()
const isOpen = ref(false)
const current = computed(() =>
  catalog.sections[props.kind].data?.categories.find(({ id }) => id === model.value)?.name ?? 'Tous les dossiers')

/** The bars around the page come and go: only the scrolling element knows how much room is left. */
const pageHeight = ref(0)
const page = useScrollContainer()
let observer: ResizeObserver | undefined
onMounted(() => {
  const element = page.element.value
  if (props.variant !== 'column' || !element) return
  pageHeight.value = element.clientHeight
  observer = new ResizeObserver(() => { pageHeight.value = element.clientHeight })
  observer.observe(element)
})
onBeforeUnmount(() => observer?.disconnect())
</script>
