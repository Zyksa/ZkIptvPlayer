import { onScopeDispose, readonly, shallowRef, toValue, watchEffect, type MaybeRefOrGetter } from 'vue'

const title = shallowRef<string | null>(null)

/** Read by the shell: the window title, and what is announced when the screen changes. */
export const screenTitle = readonly(title)

/** For a screen whose name depends on what it shows. The others take theirs from the route. */
export function usePageTitle(next: MaybeRefOrGetter<string | undefined>): void {
  let mine: string | null = null
  watchEffect(() => {
    mine = toValue(next) || null
    title.value = mine
  })
  onScopeDispose(() => {
    // The next screen may already have written its own.
    if (title.value === mine) title.value = null
  })
}
