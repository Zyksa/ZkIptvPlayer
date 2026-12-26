<template>
  <div class="ui-tabs">
    <div ref="list" role="tablist" class="ui-tablist" :aria-label="label" @keydown="onKeydown">
      <button
        v-for="tab in tabs"
        :id="tabId(tab.id)"
        :key="tab.id"
        type="button"
        role="tab"
        class="ui-tab"
        :aria-selected="tab.id === model"
        :aria-controls="$slots.default && tab.id === model ? panelId : undefined"
        :tabindex="tab.id === focusable ? 0 : -1"
        :disabled="tab.disabled"
        @click="model = tab.id"
      >
        {{ tab.label }}
        <span v-if="tab.count !== undefined" class="ui-tab-count">{{ formatCount(tab.count) }}</span>
      </button>
    </div>
    <div v-if="$slots.default" :id="panelId" role="tabpanel" :aria-labelledby="tabId(model)">
      <slot :active="model" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, useId, useTemplateRef, watch } from 'vue'
import type { TabItem } from './types'

const props = defineProps<{
  /** Names the group for screen readers: "Saisons". */
  label: string
  tabs: readonly TabItem[]
}>()
const model = defineModel<string>({ required: true })
defineSlots<{ default?(props: { active: string }): unknown }>()

const id = useId()
const panelId = `${id}-panel`
const list = useTemplateRef('list')
const enabled = computed(() => props.tabs.filter((tab) => !tab.disabled))
// If the selected tab is missing, the keyboard still needs a way in.
const focusable = computed(() =>
  (enabled.value.find((tab) => tab.id === model.value) ?? enabled.value[0])?.id)

const numbers = new Intl.NumberFormat('fr-FR')
const formatCount = (count: number) => numbers.format(count)
const tabId = (tab: string) => `${id}-tab-${tab}`

function onKeydown(event: KeyboardEvent) {
  const last = enabled.value.length - 1
  const current = enabled.value.findIndex((tab) => tab.id === focusable.value)
  const target = {
    ArrowRight: current === last ? 0 : current + 1,
    ArrowLeft: current === 0 ? last : current - 1,
    Home: 0,
    End: last,
  }[event.key]
  if (target === undefined || last < 0 || event.altKey || event.ctrlKey || event.metaKey) return
  event.preventDefault()
  model.value = enabled.value[target].id
  document.getElementById(tabId(enabled.value[target].id))?.focus()
}

// Counts often arrive later, and push the selected tab out of view.
const widths = () => props.tabs.map((tab) => `${tab.label} ${tab.count}`).join()
watch([model, widths], async () => {
  await nextTick()
  // Not scrollIntoView(), which would also scroll the page to the tabs when it opens.
  const box = list.value
  const tab = box?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!box || !tab) return
  const [outer, inner] = [box.getBoundingClientRect(), tab.getBoundingClientRect()]
  box.scrollLeft += inner.left + inner.width / 2 - (outer.left + outer.width / 2)
}, { immediate: true, flush: 'post' })
</script>
