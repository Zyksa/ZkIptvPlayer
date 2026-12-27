import { ref } from 'vue'

/** Text whose results take the focus as soon as they are there. */
const awaited = ref<string | null>(null)

/** The first card, rather than the "Tout voir" link above it. Without any card, the first thing to press. */
export function focusResults(): void {
  const control = `:is(a[href], button):not([tabindex="-1"], :disabled, [aria-disabled='true'])`
  const first = document.querySelector<HTMLElement>(`[data-search-results] [data-index] ${control}`)
    ?? document.querySelector<HTMLElement>(`[data-search-results] ${control}`)
  first?.focus()
}

/** What is on screen may still answer the letters typed before: the search screen says when it does not any more. */
export const resultFocus = {
  awaited,
  /** Only while the search field still has the focus: the user may have gone elsewhere meanwhile. */
  arrive() {
    awaited.value = null
    if (document.activeElement?.closest('[role="search"]')) focusResults()
  },
}
