import { inject, markRaw, provide, type InjectionKey, type Ref } from 'vue'

/** Where a list is scrolled to. Counted in items, because its height changes with the width of the window. */
export interface ListPosition {
  key: string
  index: number
  /** Pixels already scrolled past the top of the row of this item. */
  offset: number
  /** Item the Tab key leads to. */
  activeKey?: string
}

/** A virtual list on the page. Registered by VirtualCollection, read by useScrollMemory. */
export interface ScrollList {
  readonly id: string
  /** null when the top of the screen is above or below this list. */
  position(): ListPosition | null
  /** Scroll offset that shows `position` again, or null while the list has nothing to show. */
  restore(position: ListPosition): number | null
}

export interface ScrollContainer {
  readonly element: Readonly<Ref<HTMLElement | null>>
  readonly lists: Set<ScrollList>
}

const SCROLL_CONTAINER: InjectionKey<ScrollContainer> = Symbol('scroll container')

/**
 * Called by whoever owns the scrolling element: the shell, for its `<main>`.
 *
 * That element has `overflow-y: auto` and a height that does not depend on its content. If a bar covers
 * its top or its bottom, it says so with `scroll-padding`, so that keyboard moves never hide an item.
 */
export function provideScrollContainer(element: Readonly<Ref<HTMLElement | null>>): ScrollContainer {
  const container: ScrollContainer = { element, lists: markRaw(new Set<ScrollList>()) }
  provide(SCROLL_CONTAINER, container)
  return container
}

export function useScrollContainer(): ScrollContainer {
  const container = inject(SCROLL_CONTAINER, null)
  if (!container) throw new Error('No scroll container: call provideScrollContainer() in a parent component')
  return container
}
