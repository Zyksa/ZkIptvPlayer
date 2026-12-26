import { onScopeDispose, readonly, ref, watch, type Ref } from 'vue'
import { hasOpenDialog } from '@/ui'

export const HIDE_AFTER_MS = 3_500

interface ControlsOptions {
  /** The bars that hide. */
  root: Readonly<Ref<HTMLElement | null>>
  /** The picture is moving: there is something to uncover. */
  mayHide(): boolean
  /** A side panel or a message of the player is open. */
  isBusy(): boolean
}

/** Shows the bars of the player at the first gesture, and hides them once nobody uses them. */
export function useControls({ root, mayHide, isBusy }: ControlsOptions): { isShown: Readonly<Ref<boolean>>; show(): void } {
  const isShown = ref(true)
  let timer: ReturnType<typeof setTimeout> | undefined

  function show() {
    isShown.value = true
    clearTimeout(timer)
    if (mayHide()) timer = setTimeout(hide, HIDE_AFTER_MS)
  }

  function hide() {
    if (!mayHide()) return
    if (isBusy() || hasOpenDialog() || root.value?.querySelector('[aria-haspopup="menu"][aria-expanded="true"]')) return show()
    const { activeElement } = document
    if (activeElement instanceof HTMLElement && root.value?.contains(activeElement)) {
      if (activeElement.matches(':focus-visible')) return show()
      // A button that was only clicked keeps the focus: hidden with it, it would send the focus back to the page.
      activeElement.closest('main')?.focus()
    }
    isShown.value = false
  }

  watch(mayHide, show, { immediate: true })

  // Before anyone else: whatever the key does, its effect can be seen.
  window.addEventListener('keydown', show, true)
  onScopeDispose(() => {
    clearTimeout(timer)
    window.removeEventListener('keydown', show, true)
  })

  return { isShown: readonly(isShown), show }
}
