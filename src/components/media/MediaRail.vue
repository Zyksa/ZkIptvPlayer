<template>
  <section class="media-rail" :aria-labelledby="titleId">
    <div class="media-rail-head">
      <h2 :id="titleId" class="media-rail-title">{{ title }}</h2>
      <UiButton v-if="to" variant="quiet" :to="to" :aria-describedby="titleId">Tout voir</UiButton>
      <!-- For the mouse. The arrow keys already move through the cards. -->
      <div v-if="canGoBack || canGoOn" class="media-rail-arrows">
        <UiIconButton label="Vers la gauche" tabindex="-1" :disabled="!canGoBack" @click="turn(-1)"><ChevronLeft aria-hidden="true" /></UiIconButton>
        <UiIconButton label="Vers la droite" tabindex="-1" :disabled="!canGoOn" @click="turn(1)"><ChevronRight aria-hidden="true" /></UiIconButton>
      </div>
    </div>
    <ul
      ref="track"
      class="media-rail-track"
      role="list"
      :aria-labelledby="titleId"
      @keydown="onKeydown"
      @focusin="onFocusin"
      @focusout="onFocusout"
      @scroll.passive="updateArrows"
    >
      <CollectionItem
        v-for="(item, index) in items"
        :key="itemKey(item)"
        class="media-rail-item"
        :index="index"
        :total="items.length"
        :tab-stop="index === active"
        :style="{ width: `${itemWidth}rem` }"
      >
        <slot :item="item" :index="index" :tabindex="index === active ? 0 : -1" />
      </CollectionItem>
    </ul>
  </section>
</template>

<script setup lang="ts" generic="T">
// One row that scrolls sideways, for a few dozen cards at most: all of them are in the page.
import './media.css'
import { onBeforeUnmount, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { UiButton, UiIconButton } from '@/ui'
import CollectionItem from './CollectionItem.vue'
import { useItemFocus } from './item-focus'

const props = defineProps<{
  /** Heading of the row: "Reprendre". */
  title: string
  items: readonly T[]
  itemKey: (item: T) => string
  /** In rem, see RAIL_WIDTH. */
  itemWidth: number
  /** Adds "Tout voir". */
  to?: RouteLocationRaw
}>()

defineSlots<{
  /** The cards of this folder read `tabindex` by themselves. Give it to any other link or button. */
  default(props: { item: T; index: number; tabindex: number }): unknown
}>()

const titleId = useId()
const track = useTemplateRef('track')
const canGoBack = ref(false)
const canGoOn = ref(false)

const { active, focusItem, onFocusin, onFocusout, isPlainKey } = useItemFocus<T>({
  root: track,
  items: () => props.items,
  itemKey: (item) => props.itemKey(item),
  reveal: (index) => track.value?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
})

function updateArrows() {
  const element = track.value
  if (!element) return
  canGoBack.value = element.scrollLeft > 1
  canGoOn.value = element.scrollLeft < element.scrollWidth - element.clientWidth - 1
}

function turn(direction: 1 | -1) {
  const element = track.value
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches
  element?.scrollBy({ left: direction * element.clientWidth * 0.85, behavior: isCalm ? 'auto' : 'smooth' })
}

function onKeydown(event: KeyboardEvent) {
  if (!isPlainKey(event)) return
  const last = props.items.length - 1
  const target = { ArrowRight: active.value + 1, ArrowLeft: active.value - 1, Home: 0, End: last }[event.key]
  if (target === undefined) return
  event.preventDefault()
  void focusItem(target)
}

let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(updateArrows)
  if (track.value) observer.observe(track.value)
})
onBeforeUnmount(() => observer?.disconnect())
watch(() => props.items.length, updateArrows, { flush: 'post' })
</script>
