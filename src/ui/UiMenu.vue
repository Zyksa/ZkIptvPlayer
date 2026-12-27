<template>
  <div ref="root" class="ui-menu">
    <slot name="trigger" :props="triggerProps" :open="open" />
    <!-- `popover` puts the menu above everything without moving it in the document:
         it is never cut off by a scrolling list, and stays usable inside a dialog. -->
    <div
      v-if="open"
      ref="popup"
      popover="manual"
      class="ui-menu-popup"
      @click.stop
      @keydown="onMenuKeydown"
      @focusout="onFocusout"
    >
      <div v-if="$slots.header" class="ui-menu-header"><slot name="header" /></div>
      <div :id="menuId" role="menu" :aria-label="label">
        <div
          v-for="(group, index) in groups"
          :key="index"
          class="ui-menu-group"
          :role="group.label ? 'group' : 'none'"
          :aria-labelledby="group.label ? `${menuId}-group-${index}` : undefined"
        >
          <p v-if="group.label" :id="`${menuId}-group-${index}`" class="ui-menu-group-label">{{ group.label }}</p>
          <button
            v-for="item in group.items"
            :key="item.id"
            type="button"
            class="ui-menu-item"
            tabindex="-1"
            :role="item.kind ? `menuitem${item.kind}` : 'menuitem'"
            :aria-checked="item.kind ? !!item.checked : undefined"
            :aria-disabled="item.disabled || undefined"
            :data-danger="item.danger ? '' : undefined"
            @click="choose(item)"
            @pointermove="($event.currentTarget as HTMLElement).focus({ preventScroll: true })"
          >
            <Check v-if="item.kind" class="ui-menu-check" :data-off="item.checked ? undefined : ''" aria-hidden="true" />
            <component :is="item.icon" v-else-if="item.icon" aria-hidden="true" />
            <span class="ui-menu-item-text">
              {{ item.label }}
              <span v-if="item.hint" class="ui-menu-item-hint">{{ item.hint }}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue'
import { Check } from 'lucide-vue-next'
import type { MenuItem } from './types'

const props = withDefaults(defineProps<{
  /** Names the menu for screen readers: "Options de lecture". */
  label: string
  items: readonly MenuItem[]
  /** Edge of the trigger the menu lines up with. It opens upwards when there is no room below. */
  align?: 'start' | 'end'
}>(), { align: 'start' })

const emit = defineEmits<{ select: [id: string] }>()

defineSlots<{
  /** Spread `props` on the one button that opens the menu: `<UiButton v-bind="props">`. */
  trigger(props: { props: typeof triggerProps.value; open: boolean }): unknown
  /** Text above the choices. Nothing clickable: the arrow keys cannot reach it. */
  header?(): unknown
}>()

const open = ref(false)
const root = useTemplateRef('root')
const popup = useTemplateRef('popup')
const menuId = useId()

const triggerProps = computed(() => ({
  'aria-haspopup': 'menu' as const,
  'aria-expanded': open.value,
  'aria-controls': open.value ? menuId : undefined,
  onClick: () => (open.value ? close() : show('first')),
  onKeydown: onTriggerKeydown,
}))

const groups = computed(() => {
  const result: { label?: string; items: MenuItem[] }[] = []
  for (const item of props.items) {
    const current = result.at(-1)
    if (current && current.label === item.group && !item.separated) current.items.push(item)
    else result.push({ label: item.group, items: [item] })
  }
  return result
})

const trigger = () => root.value?.querySelector<HTMLElement>('[aria-haspopup="menu"]')
const entries = () => [...popup.value?.querySelectorAll<HTMLElement>('.ui-menu-item') ?? []]

async function show(focus: 'first' | 'last') {
  open.value = true
  await nextTick()
  popup.value?.showPopover?.()
  place()
  entries().at(focus === 'first' ? 0 : -1)?.focus()
  document.addEventListener('pointerdown', onOutsidePointer, true)
  window.addEventListener('scroll', onOutsideScroll, true)
  window.addEventListener('resize', close)
  // "Précédent" of the browser: the screen changes under the menu.
  window.addEventListener('popstate', close)
}

function close() {
  if (!open.value) return
  // Before the menu disappears, otherwise the focus falls back to the page.
  if (popup.value?.contains(document.activeElement)) trigger()?.focus()
  stopListening()
  open.value = false
}

function stopListening() {
  document.removeEventListener('pointerdown', onOutsidePointer, true)
  window.removeEventListener('scroll', onOutsideScroll, true)
  window.removeEventListener('resize', close)
  window.removeEventListener('popstate', close)
}
onBeforeUnmount(stopListening)

let placedAt = { top: 0, left: 0 }

function place() {
  const anchor = trigger()?.getBoundingClientRect()
  const menu = popup.value
  if (!anchor || !menu) return
  placedAt = anchor
  const margin = 8
  const gap = 4
  const top = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-top')) || 0
  const above = anchor.top - top - gap - margin
  const below = window.innerHeight - anchor.bottom - gap - margin
  const { offsetWidth: width, scrollHeight: height } = menu
  const upwards = below < height && above > below
  const left = props.align === 'end' ? anchor.right - width : anchor.left
  menu.style.maxHeight = `${upwards ? above : below}px`
  menu.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - width - margin))}px`
  menu.style.top = upwards ? `${anchor.top - gap - menu.offsetHeight}px` : `${anchor.bottom + gap}px`
}

function choose(item: MenuItem) {
  if (item.disabled) return
  // The focus is back on the trigger first: a dialog opened by the choice will return to it.
  close()
  emit('select', item.id)
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (open.value || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
  event.preventDefault()
  event.stopPropagation()
  show(event.key === 'ArrowDown' ? 'first' : 'last')
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
let typed = ''
let typedAt = 0

function onMenuKeydown(event: KeyboardEvent) {
  const items = entries()
  const current = items.indexOf(document.activeElement as HTMLElement)
  let target: number | undefined

  switch (event.key) {
    case 'ArrowDown': target = (current + 1) % items.length; break
    case 'ArrowUp': target = current <= 0 ? items.length - 1 : current - 1; break
    case 'Home': target = 0; break
    case 'End': target = items.length - 1; break
    case 'Escape': close(); break
    // The focus goes back to the trigger, then the browser moves on from there.
    case 'Tab': close(); return
    default: {
      if (event.key.length !== 1 || event.key === ' ' || event.ctrlKey || event.altKey || event.metaKey) return
      const now = Date.now()
      const continued = now - typedAt < 600
      typed = continued ? typed + plain(event.key) : plain(event.key)
      typedAt = now
      const from = continued ? current : current + 1
      const offset = items.findIndex((_, index) =>
        plain(items[(from + index) % items.length].textContent ?? '').startsWith(typed))
      if (offset !== -1) target = (from + offset) % items.length
    }
  }
  // Handled here: neither the list nor the dialog around the menu should react.
  event.preventDefault()
  event.stopPropagation()
  if (target !== undefined) items[target]?.focus()
}

function onOutsidePointer(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) close()
}

function onOutsideScroll() {
  const position = trigger()?.getBoundingClientRect()
  // Some scrolling does not move the trigger, or ended just before the menu opened.
  if (!position || Math.abs(position.top - placedAt.top) > 1 || Math.abs(position.left - placedAt.left) > 1) close()
}

function onFocusout(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (next && !root.value?.contains(next)) close()
}
</script>
