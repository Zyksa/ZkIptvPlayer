<template>
  <UiMenu label="Trier" :items="items" align="end" @select="choose">
    <template #trigger="{ props: trigger }">
      <UiButton v-bind="trigger" class="catalog-sort" variant="quiet" title="Trier">
        <template #icon><ArrowUpDown aria-hidden="true" /></template>
        <span class="sr-only">Trier : </span><span class="catalog-sort-label">{{ SORT_LABEL[model] }}</span>
      </UiButton>
    </template>
  </UiMenu>
</template>

<script setup lang="ts" generic="T extends SortOption | 'relevance'">
// Order of a list of the catalog, or of the results of a search.
import { computed } from 'vue'
import { ArrowUpDown } from 'lucide-vue-next'
import type { SortOption } from '@/contracts'
import { UiButton, UiMenu, type MenuItem } from '@/ui'
import { SORT_LABEL } from './texts'

const props = defineProps<{ options: readonly T[] }>()
const model = defineModel<T>({ required: true })

const items = computed<MenuItem[]>(() => props.options.map((id) => ({ id, label: SORT_LABEL[id], kind: 'radio', checked: id === model.value })))

function choose(id: string) {
  const next = props.options.find((option) => option === id)
  if (next) model.value = next
}
</script>
