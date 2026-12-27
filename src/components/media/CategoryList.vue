<template>
  <div class="category-list">
    <UiField
      v-if="visible.length > MAX_WITHOUT_FILTER"
      v-model="filter"
      class="category-list-filter"
      type="search"
      label="Filtrer les dossiers"
      hide-label
      placeholder="Filtrer les dossiers"
      clearable
      autocomplete="off"
    >
      <template #leading><ListFilter /></template>
    </UiField>
    <!-- Always in sight: a section opens again on the folder it was left on, which can be far down the list. -->
    <CategoryRow
      v-if="!filter.trim()"
      ref="all"
      class="category-list-all"
      name="Tous"
      :count="total"
      :is-current="modelValue === null"
      visibility="all"
      @choose="choose(null)"
      @keydown.down.prevent="collection?.focusItem(0)"
    />
    <div ref="scroller" class="category-list-scroller" @keydown.up.capture="onUp">
      <VirtualCollection
        v-slot="{ item, tabindex }"
        ref="collection"
        :items="rows"
        :item-key="(row) => row.key"
        :sizing="ROWS"
        label="Dossiers"
      >
        <button
          v-if="item.type === 'toggle'"
          type="button"
          class="ui-item category-row-toggle"
          :aria-expanded="showHidden"
          :tabindex="tabindex"
          @click="showHidden = !showHidden"
        >
          <ChevronDown aria-hidden="true" />
          <span class="ui-item-label">Dossiers masqués</span>
          <span class="ui-item-count">{{ format(hidden.length) }}</span>
        </button>
        <CategoryRow
          v-else
          :name="item.name"
          :count="item.count"
          :is-current="modelValue === item.id"
          :visibility="item.type"
          @choose="choose(item.id)"
          @toggle="setHidden(item, item.type === 'visible')"
        />
      </VirtualCollection>
    </div>
    <p v-if="filter.trim() && !hasMatch" class="category-list-empty" role="status">Aucun dossier ne contient « {{ filter.trim() }} ».</p>
  </div>
</template>

<script setup lang="ts">
// Folders of the provider: shared by the column and the dialog of CategoryPicker.
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { ChevronDown, ListFilter } from 'lucide-vue-next'
import type { SectionKind } from '@/contracts'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { foldText } from '@/domain/text'
import { useCatalogStore } from '@/stores/catalog'
import { useLibraryStore } from '@/stores/library'
import { UiField, useToast } from '@/ui'
import CategoryRow from './CategoryRow.vue'
import VirtualCollection from './VirtualCollection.vue'
import type { CollectionSizing } from './collection-layout'

type FolderRow = { type: 'visible' | 'hidden'; key: string; id: string; name: string; count: number }
type Row = FolderRow | { type: 'toggle'; key: string }

const props = defineProps<{ kind: SectionKind; modelValue: string | null }>()
/** `chosen`: the user picked a folder, as opposed to hiding the current one. */
const emit = defineEmits<{ 'update:modelValue': [id: string | null]; chosen: [] }>()

const MAX_WITHOUT_FILTER = 15
const ROWS: CollectionSizing = { gap: 0, rowGap: 0.125, height: () => 2.5, skeleton: 'block' }

const catalog = useCatalogStore()
const library = useLibraryStore()
const toast = useToast()

const scroller = useTemplateRef('scroller')
const collection = useTemplateRef('collection')
const all = useTemplateRef('all')
provideScrollContainer(scroller)

const filter = ref('')
const showHidden = ref(false)
const format = (count: number) => count.toLocaleString('fr-FR')

const visible = computed(() => catalog.visibleCategories(props.kind))
const hidden = computed(() => {
  const ids = new Set(library.hiddenCategories[props.kind])
  return catalog.sections[props.kind].data?.categories.filter(({ id }) => ids.has(id)) ?? []
})

const matches = computed(() => {
  const wanted = foldText(filter.value)
  return ({ name }: { name: string }) => !wanted || foldText(name).includes(wanted)
})
const shownVisible = computed(() => visible.value.filter(matches.value))
const shownHidden = computed(() => hidden.value.filter(matches.value))
const hasMatch = computed(() => shownVisible.value.length + shownHidden.value.length > 0)

/** The order does not matter for a count: this list is the one most often already built. */
const total = computed(() => catalog.list(props.kind, null, 'name_asc').length)
const rows = computed<Row[]>(() => {
  const toRow = (type: 'visible' | 'hidden') => ({ id, name, count }: { id: string; name: string; count: number }): FolderRow =>
    ({ type, key: `${type}:${id}`, id, name, count })
  return [
    ...shownVisible.value.map(toRow('visible')),
    ...(shownHidden.value.length > 0 ? [{ type: 'toggle' as const, key: 'toggle' }] : []),
    ...(showHidden.value ? shownHidden.value.map(toRow('hidden')) : []),
  ]
})

function choose(id: string | null) {
  emit('update:modelValue', id)
  emit('chosen')
}

function setHidden({ id, name }: FolderRow, isHidden: boolean) {
  const { kind } = props
  toast.undo(`${isHidden ? 'Dossier masqué' : 'Dossier réaffiché'} : ${name}`, library.setCategoryHidden(kind, id, isHidden).undo)
  if (isHidden && props.modelValue === id) emit('update:modelValue', null)
}

/** The arrow keys go through "Tous" and the folders as through a single list. */
function onUp(event: KeyboardEvent) {
  if (!all.value || !(event.target as HTMLElement).closest('[data-index="0"]')) return
  event.preventDefault()
  event.stopPropagation()
  ;(all.value.$el as HTMLElement).querySelector('button')?.focus()
}

function showCurrent() {
  const index = rows.value.findIndex((row) => row.type !== 'toggle' && row.id === props.modelValue)
  if (index >= 0) collection.value?.reveal(index)
}
onMounted(() => requestAnimationFrame(showCurrent))
watch(() => props.modelValue, showCurrent, { flush: 'post' })
</script>
