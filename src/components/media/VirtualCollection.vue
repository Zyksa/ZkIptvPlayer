<template>
  <div ref="root" class="media-collection" :aria-busy="showSkeletons || undefined">
    <span ref="probe" class="media-rem-probe" aria-hidden="true" />
    <!-- An empty list is not announced as a list: the screen shows its own message. -->
    <ul
      v-if="items.length > 0"
      role="list"
      :aria-label="label"
      :style="{ height: `${rowCount * layout.rowStep}px` }"
      @keydown="onKeydown"
      @focusin="onFocusin"
      @focusout="onFocusout"
    >
      <CollectionItem
        v-for="cell in cells"
        :key="cell.key"
        class="media-cell"
        :index="cell.index"
        :total="items.length"
        :tab-stop="cell.index === tabStop"
        :style="cell.style"
      >
        <slot :item="cell.item" :index="cell.index" :tabindex="cell.index === tabStop ? 0 : -1" />
      </CollectionItem>
    </ul>
    <div v-else-if="showSkeletons" class="media-skeletons" :style="{ height: `${SKELETON_ROWS * layout.rowStep}px` }">
      <UiSkeleton
        v-for="index in SKELETON_ROWS * layout.columns"
        :key="index"
        class="media-cell"
        :shape="sizing.skeleton"
        :style="styleOf(index - 1)"
      />
    </div>
  </div>
</template>

<script setup lang="ts" generic="T">
// Grid or list of any length, drawn inside the scrolling element of the page. Only the visible rows exist.
import './media.css'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/vue-virtual'
import { UiSkeleton } from '@/ui'
import { useScrollContainer, type ListPosition, type ScrollList } from '@/composables/useScrollContainer'
import CollectionItem from './CollectionItem.vue'
import { layoutFor, type CollectionSizing } from './collection-layout'
import { useItemFocus } from './item-focus'

const props = defineProps<{
  items: readonly T[]
  /** Unique in the list, stable from one display to the next. */
  itemKey: (item: T) => string
  /** Names the list for screen readers: "Films". Two lists of one page need two names. */
  label: string
  /** POSTER_GRID, CHANNEL_GRID or MEDIA_LIST. */
  sizing: CollectionSizing
  /** Shows skeletons as long as `items` is empty. */
  loading?: boolean
}>()

defineSlots<{
  /** The cards of this folder read `tabindex` by themselves. Give it to any other link or button. */
  default(props: { item: T; index: number; tabindex: number }): unknown
}>()

const SKELETON_ROWS = 4
/** Pixels drawn above and below the screen, so that scrolling does not uncover an empty row. */
const OVERSCAN = 240
/** Room for the focus ring above or below a card. */
const RING = 6
/** Shift + Page jumps by a twentieth of the list, or crossing 200,000 films would take minutes. */
const JUMPS = 20

const container = useScrollContainer()
const root = useTemplateRef('root')
const probe = useTemplateRef('probe')

const width = ref(0)
const rem = ref(16)
/** Distance from the top of the scrolled content to the top of the list. */
const margin = ref(0)

const layout = computed(() => layoutFor(props.sizing, width.value, rem.value))
const rowCount = computed(() => (width.value > 0 ? Math.ceil(props.items.length / layout.value.columns) : 0))
const rowOf = (index: number) => Math.floor(index / layout.value.columns)
const showSkeletons = computed(() => !!props.loading && props.items.length === 0)

const { active, isInside, focusItem, onFocusin, onFocusout, isPlainKey } = useItemFocus<T>({
  root, items: () => props.items, itemKey: (item) => props.itemKey(item), reveal,
})

// The row in use stays in the document even far from the screen, otherwise scrolling with the wheel loses the focus.
const virtualizer = useVirtualizer(computed(() => {
  const pinned = rowOf(active.value)
  return {
    count: rowCount.value,
    getScrollElement: () => container.element.value,
    estimateSize: () => layout.value.rowStep,
    scrollMargin: margin.value,
    overscan: Math.ceil(OVERSCAN / layout.value.rowStep),
    rangeExtractor: (range: Range) => {
      const rows = defaultRangeExtractor(range)
      if (pinned >= range.count || rows.includes(pinned)) return rows
      return [...rows, pinned].sort((a, b) => a - b)
    },
  }
}))
watch(() => layout.value.rowStep, () => virtualizer.value.measure())

function styleOf(index: number) {
  const { columns, columnStep, rowStep, cellWidth, cellHeight } = layout.value
  return {
    top: `${Math.floor(index / columns) * rowStep}px`,
    left: `${(index % columns) * columnStep}px`,
    width: `${cellWidth}px`,
    height: `${cellHeight}px`,
  }
}

const cells = computed(() => {
  const { columns } = layout.value
  return virtualizer.value.getVirtualItems().flatMap((row) => {
    const first = row.index * columns
    return props.items.slice(first, first + columns).map((item, column) =>
      ({ item, index: first + column, key: props.itemKey(item), style: styleOf(first + column) }))
  })
})

/** Tab enters the list on the last card used, or on the first visible one if that card is out of sight. */
const tabStop = computed(() => {
  const range = virtualizer.value.range
  const row = rowOf(active.value)
  if (isInside.value || !range || (row >= range.startIndex && row <= range.endIndex)) return active.value
  return range.startIndex * layout.value.columns
})

// ---------------------------------------------------------------- scrolling

/** Height hidden by a sticky bar: `scroll-padding` on the container, plus `scroll-margin` on this component. */
function covered(element: HTMLElement) {
  const outer = getComputedStyle(element)
  const inner = root.value ? getComputedStyle(root.value) : null
  const pixels = (value: string | undefined) => Number.parseFloat(value ?? '') || 0
  return {
    top: pixels(outer.scrollPaddingTop) + pixels(inner?.scrollMarginTop),
    bottom: pixels(outer.scrollPaddingBottom) + pixels(inner?.scrollMarginBottom),
  }
}

function reveal(index: number) {
  const element = container.element.value
  if (!element) return
  const hidden = covered(element)
  const top = margin.value + rowOf(index) * layout.value.rowStep
  const bottom = top + layout.value.cellHeight
  const lowest = element.clientHeight - hidden.bottom - RING
  let target = element.scrollTop
  if (top - RING < target + hidden.top) target = top - RING - hidden.top
  else if (bottom > target + lowest) target = bottom - lowest
  // Back on the first row: also show what introduces the list, when both fit.
  if (rowOf(index) === 0 && bottom <= lowest) target = 0
  if (target !== element.scrollTop) element.scrollTop = target
}

function position(): ListPosition | null {
  const element = container.element.value
  if (!element || rowCount.value === 0) return null
  const { rowStep, columns } = layout.value
  const into = element.scrollTop + covered(element).top - margin.value
  const row = Math.floor(into / rowStep)
  if (into <= 0 || row >= rowCount.value) return null
  const index = row * columns
  return {
    key: props.itemKey(props.items[index]),
    index,
    offset: into - row * rowStep,
    activeKey: props.items[active.value] && props.itemKey(props.items[active.value]),
  }
}

function indexOfKey(key: string | undefined): number {
  return key === undefined ? -1 : props.items.findIndex((item) => props.itemKey(item) === key)
}

function topOf({ key, index, offset }: ListPosition): number {
  const element = container.element.value
  const found = indexOfKey(key)
  const row = rowOf(found >= 0 ? found : Math.min(index, props.items.length - 1))
  return margin.value + row * layout.value.rowStep + offset - (element ? covered(element).top : 0)
}

function restore(saved: ListPosition): number | null {
  if (rowCount.value === 0) return null
  updateMargin()
  active.value = Math.max(0, indexOfKey(saved.activeKey))
  return topOf(saved)
}

const handle: ScrollList = { get id() { return props.label }, position, restore }

// ---------------------------------------------------------------- measuring

function updateMargin() {
  const element = container.element.value
  if (!element || !root.value) return
  const top = root.value.getBoundingClientRect().top - element.getBoundingClientRect().top - element.clientTop + element.scrollTop
  // Positions are rounded to a fraction of a pixel: without this, every scroll would redraw the list.
  if (Math.abs(top - margin.value) >= 0.5) margin.value = top
}

async function measure() {
  if (!root.value || !probe.value) return
  const nextWidth = root.value.clientWidth
  const nextRem = probe.value.getBoundingClientRect().width || 16
  // Hidden for a moment, behind another tab for instance: keep everything in place.
  if (nextWidth === 0) return
  if (nextWidth === width.value && nextRem === rem.value) return updateMargin()

  // Other columns, other heights: stay on the same item.
  const kept = width.value > 0 ? position() : null
  width.value = nextWidth
  rem.value = nextRem
  updateMargin()
  if (!kept) return
  await nextTick()
  if (container.element.value) container.element.value.scrollTop = topOf(kept)
}

let observer: ResizeObserver | null = null
const attached = shallowRef<HTMLElement | null>(null)

onMounted(() => {
  container.lists.add(handle)
  attached.value = container.element.value
  void measure()
  // What stands above the list changes the size of one of its ancestors.
  observer = new ResizeObserver(() => { void measure() })
  if (probe.value) observer.observe(probe.value)
  for (let node: HTMLElement | null = root.value; node; node = node.parentElement) {
    observer.observe(node)
    if (node === container.element.value) break
  }
  attached.value?.addEventListener('scroll', updateMargin, { passive: true })
})

onBeforeUnmount(() => {
  container.lists.delete(handle)
  observer?.disconnect()
  attached.value?.removeEventListener('scroll', updateMargin)
})

// ---------------------------------------------------------------- keyboard

function onKeydown(event: KeyboardEvent) {
  if (!isPlainKey(event)) return
  const { columns, rowStep } = layout.value
  const last = props.items.length - 1
  const index = active.value
  const element = container.element.value
  const hidden = element ? covered(element) : { top: 0, bottom: 0 }
  const visibleRows = Math.max(1, Math.floor(((element?.clientHeight ?? 0) - hidden.top - hidden.bottom) / rowStep))
  const page = event.shiftKey ? Math.max(visibleRows * columns, Math.ceil((last + 1) / JUMPS)) : visibleRows * columns

  let target: number
  switch (event.key) {
    case 'ArrowRight': if (columns === 1) return; target = index + 1; break
    case 'ArrowLeft': if (columns === 1) return; target = index - 1; break
    // From the row before the last one, even where the last row is shorter.
    case 'ArrowDown': target = rowOf(index) < rowOf(last) ? Math.min(index + columns, last) : index; break
    case 'ArrowUp': target = index - columns >= 0 ? index - columns : index; break
    case 'Home': target = 0; break
    case 'End': target = last; break
    case 'PageDown': target = Math.min(index + page, last); break
    case 'PageUp': target = Math.max(index - page, 0); break
    default: return
  }
  event.preventDefault()
  void focusItem(target)
}

defineExpose({
  /** Gives the focus to an item, wherever it is in the list. */
  focusItem,
  /** Scrolls just enough to show an item entirely, without moving the focus. */
  reveal,
})
</script>
