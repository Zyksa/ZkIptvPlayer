import { computed, inject, nextTick, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref } from 'vue'

const ITEM_TABINDEX: InjectionKey<ComputedRef<number>> = Symbol('item tabindex')

/** For CollectionItem: tells the card inside whether the Tab key may stop on it. */
export function provideItemTabindex(isTabStop: () => boolean): void {
  provide(ITEM_TABINDEX, computed(() => (isTabStop() ? 0 : -1)))
}

/**
 * `tabindex` for every link and button of a card. In a list, Tab stops on one card only, otherwise
 * leaving a list of 200,000 films would take forever. Undefined outside a list.
 */
export function useItemTabindex(): ComputedRef<number> | undefined {
  return inject(ITEM_TABINDEX, undefined)
}

interface ItemFocusOptions<T> {
  root: Readonly<Ref<HTMLElement | null>>
  items: () => readonly T[]
  itemKey: (item: T) => string
  /** Scrolls until the item is entirely visible. */
  reveal: (index: number) => void
}

/** Keyboard focus shared by VirtualCollection and MediaRail. The card in use follows its item when the list changes. */
export function useItemFocus<T>({ root, items, itemKey, reveal }: ItemFocusOptions<T>) {
  const active = ref(0)
  const isInside = ref(false)

  /** The first control of a card is always its main one. */
  const controlOf = (index: number) =>
    root.value?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.querySelector<HTMLElement>('a[href], button')

  async function focusItem(index: number) {
    const last = items().length - 1
    if (last < 0) return
    active.value = Math.min(Math.max(index, 0), last)
    await nextTick()
    reveal(active.value)
    controlOf(active.value)?.focus({ preventScroll: true })
  }

  function onFocusin(event: FocusEvent) {
    const target = event.target as HTMLElement
    const index = target.closest<HTMLElement>('[data-index]')?.dataset.index
    if (index === undefined) return
    isInside.value = true
    active.value = Number(index)
    // Not after a mouse press: the card would move away under the pointer.
    if (target.matches(':focus-visible')) reveal(active.value)
  }

  function onFocusout(event: FocusEvent) {
    // Without a next element the window may just have lost the focus, and it will come back here.
    const next = event.relatedTarget ?? document.activeElement
    isInside.value = !!root.value?.contains(next as Node | null)
  }

  /** Arrow keys and the like only move between cards, not inside a field or with a shortcut. */
  function isPlainKey(event: KeyboardEvent): boolean {
    return !event.defaultPrevented && !event.ctrlKey && !event.altKey && !event.metaKey
      && !(event.target as HTMLElement).closest('input, textarea, select')
  }

  watch(items, async (next, previous) => {
    const key = previous[active.value] && itemKey(previous[active.value])
    const hadFocus = !!root.value?.contains(document.activeElement)
    if (key !== undefined && !(next[active.value] && itemKey(next[active.value]) === key)) {
      const moved = next.findIndex((item) => itemKey(item) === key)
      if (moved >= 0) active.value = moved
      else active.value = hadFocus ? Math.max(0, Math.min(active.value, next.length - 1)) : 0
    }
    if (!hadFocus) return
    await nextTick()
    // The card in use was removed: go on from the one that took its place.
    if (document.activeElement && document.activeElement !== document.body) return
    if (root.value && next.length > 0) await focusItem(active.value)
    else document.querySelector<HTMLElement>('main')?.focus()
  })

  return { active, isInside, focusItem, onFocusin, onFocusout, isPlainKey }
}
