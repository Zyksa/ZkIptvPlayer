<template>
  <form role="search" class="search-box" @submit.prevent="submit">
    <UiField
      ref="field"
      v-model="text"
      label="Rechercher"
      hide-label
      type="search"
      name="q"
      clearable
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="search"
      aria-keyshortcuts="Control+K"
      :placeholder="placeholder"
      @update:model-value="schedule"
      @clear="apply"
      @keydown.esc="onEscape"
      @keydown.down="onDown"
    >
      <template #leading><Search /></template>
    </UiField>
  </form>
</template>

<script setup lang="ts">
// The only search field. It writes the address of the search page, which does the search: clearing the
// text stays on that page, and leaving it goes back to the screen the search started from.
import { computed, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search } from 'lucide-vue-next'
import { useMediaQuery } from '@/composables/useMediaQuery'
import { goBack } from '@/router'
import { queryText, searchRoute } from '@/router/links'
import { UiField } from '@/ui'
import { focusResults, resultFocus } from './result-focus'

const TYPING_MS = 150

const route = useRoute()
const router = useRouter()
const field = useTemplateRef('field')
const text = ref('')
const isSearchPage = computed(() => route.name === 'search')
const isNarrow = useMediaQuery('(max-width: 639px)')
const placeholder = computed(() => (isNarrow.value ? 'Rechercher' : 'Titre, chaîne ou dossier'))

let timer: ReturnType<typeof setTimeout> | undefined
/** Last text written in the address by this field: its echo must not undo what was typed since. */
let written: string | null = null

function schedule() {
  resultFocus.awaited.value = null
  clearTimeout(timer)
  timer = setTimeout(apply, TYPING_MS)
}

function apply() {
  clearTimeout(timer)
  timer = undefined
  const wanted = text.value.trim()
  if (isSearchPage.value) {
    if (wanted === (queryText(route.query, 'q') ?? '')) return
    written = wanted
    void router.replace({ name: 'search', query: { ...route.query, q: wanted || undefined } })
  } else if (wanted) {
    written = wanted
    openSearch(wanted)
  }
}

/** Started from a folder, a search stays in it until the user widens it. */
function openSearch(wanted: string) {
  const { section } = route.meta
  const folder = queryText(route.query, 'dossier')
  const isSection = section === 'live' || section === 'movie' || section === 'series'
  void router.push(searchRoute(wanted, isSection && folder ? { type: section, folder } : {}))
}

function submit() {
  const isPending = timer !== undefined
  if (!isSearchPage.value && !text.value.trim()) openSearch('')
  else apply()
  if (isSearchPage.value && !isPending) toResults()
}

function onDown(event: KeyboardEvent) {
  if (!isSearchPage.value) return
  event.preventDefault()
  // The last letters may not be searched yet.
  if (timer !== undefined) apply()
  toResults()
}

function toResults() {
  const wanted = text.value.trim()
  if (wanted) resultFocus.awaited.value = wanted
  else focusResults()
}

function onEscape(event: KeyboardEvent) {
  event.preventDefault()
  clearTimeout(timer)
  timer = undefined
  if (isSearchPage.value) goBack(router)
  else if (text.value) text.value = ''
  else (event.target as HTMLElement).blur()
}

watch(() => [route.path, queryText(route.query, 'q')] as const, ([, query]) => {
  if (!isSearchPage.value) resultFocus.awaited.value = null
  if (!isSearchPage.value) {
    clearTimeout(timer)
    timer = undefined
    written = null
    text.value = ''
  } else if (query !== (written || undefined)) {
    written = null
    text.value = query ?? ''
  }
}, { immediate: true })

onBeforeUnmount(() => clearTimeout(timer))

defineExpose({
  focus() {
    field.value?.focus()
    field.value?.select()
  },
})
</script>
