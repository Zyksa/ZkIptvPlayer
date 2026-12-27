import { onBeforeUnmount, onMounted } from 'vue'

const isGone = (element: Element) => !element.isConnected || element.matches(':disabled')

/**
 * When the control that has the focus goes away, the browser gives the focus to nothing: a screen reader
 * starts again from the top of the page. This gives it to the current screen, or to the dialog above it.
 * Whoever knows a better place, such as the next card of a list, only has to take the focus at once.
 */
export function useLostFocus(): void {
  let last: Element | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  function onFocusin({ target }: FocusEvent) {
    last = target instanceof Element ? target : null
  }

  function onFocusout({ target, relatedTarget }: FocusEvent) {
    if (relatedTarget || !document.hasFocus()) return
    // A click beside everything is a choice. Some browsers also send this event while they remove an element.
    queueMicrotask(() => {
      if (last === target && last && !isGone(last)) last = null
    })
  }

  function rescue() {
    const { activeElement } = document
    if (!last || !isGone(last) || (activeElement && activeElement !== document.body && activeElement !== last)) return
    last = null
    const places = [...document.querySelectorAll<HTMLElement>('main[tabindex], [role="dialog"], [role="alertdialog"]')]
    places.reverse().find((place) => !place.closest('[inert]'))?.focus({ preventScroll: true })
  }

  const observer = new MutationObserver(() => {
    if (!last || !isGone(last)) return
    clearTimeout(timer)
    timer = setTimeout(rescue)
  })

  onMounted(() => {
    document.addEventListener('focusin', onFocusin)
    document.addEventListener('focusout', onFocusout)
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['disabled'] })
  })
  onBeforeUnmount(() => {
    document.removeEventListener('focusin', onFocusin)
    document.removeEventListener('focusout', onFocusout)
    observer.disconnect()
    clearTimeout(timer)
  })
}
