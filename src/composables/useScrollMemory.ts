import { computed, nextTick, onBeforeUnmount, onMounted, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { activeAccount } from '@/stores/account-data'
import { createTabMemory } from './tab-memory'
import { useScrollContainer, type ListPosition } from './useScrollContainer'

interface Saved {
  top: number
  list?: { id: string; position: ListPosition }
  /** Address of the link that the keyboard was on: a card, to be found again when coming back from its page. */
  link?: string
}

/** What was loaded late may still make the page long enough. After that, the screen stays where it is. */
const MAX_WAIT_MS = 5_000
const MAX_SAVED = 100
const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

const memory = createTabMemory<Saved>('places', MAX_SAVED)

/**
 * Gives a screen its scroll position back, and goes to the top whenever `key` changes while it is open.
 * The key names what is on screen: `films?dossier=12&tri=name_asc`. Every screen of the shell calls it,
 * even without a list: they share one scrolling element, and a new screen has to start at the top.
 */
export function useScrollMemory(key: MaybeRefOrGetter<string>): void {
  const container = useScrollContainer()
  const accountId = activeAccount.value?.id
  // Two accounts can have a folder with the same id.
  const fullKey = computed(() => `${activeAccount.value?.id ?? ''}|${toValue(key)}`)
  /** Set while a position is still to be given back. */
  let stopWaiting: (() => void) | null = null

  function save() {
    const element = container.element.value
    // Closed by a sign-out, or by another account.
    if (!element || activeAccount.value?.id !== accountId) return
    const saved: Saved = { top: element.scrollTop }
    for (const list of container.lists) {
      const position = list.position()
      if (position) saved.list = { id: list.id, position }
    }
    const { activeElement } = document
    const link = element.contains(activeElement) && activeElement?.matches('a:focus-visible') ? activeElement.getAttribute('href') : null
    if (link) saved.link = link
    memory.set(fullKey.value, saved)
  }

  /** The cards are drawn a moment after the scroll. Only when nothing has the focus, or just the whole screen. */
  function focusLink(element: HTMLElement, link: string, attempts = 10) {
    const { activeElement } = document
    if (activeElement && activeElement !== document.body && activeElement !== element) return
    const target = element.querySelector<HTMLElement>(`a[href="${CSS.escape(link)}"]`)
    if (target) target.focus({ preventScroll: true })
    else if (attempts > 0) requestAnimationFrame(() => focusLink(element, link, attempts - 1))
  }

  /** `last`: waiting is over, take the closest position. */
  function apply(element: HTMLElement, saved: Saved, last: boolean): boolean {
    const { list } = saved
    const known = list && [...container.lists].find(({ id }) => id === list.id)
    const top = known ? known.restore(list.position) : list && !last ? null : saved.top
    if (top === null && !last) return false
    if (!list && !last && saved.top > element.scrollHeight - element.clientHeight + 1) return false
    element.scrollTop = top ?? saved.top
    if (saved.link) focusLink(element, saved.link)
    return true
  }

  function restore(element: HTMLElement, saved: Saved) {
    if (apply(element, saved, false)) return
    const deadline = Date.now() + MAX_WAIT_MS
    let frame = requestAnimationFrame(function retry() {
      const last = Date.now() > deadline
      if (apply(element, saved, last)) stopWaiting?.()
      else frame = requestAnimationFrame(retry)
    })
    const stop = () => {
      cancelAnimationFrame(frame)
      for (const type of USER_MOVES) window.removeEventListener(type, stop, true)
      stopWaiting = null
    }
    stopWaiting = stop
    // Someone who already started moving must not be pulled elsewhere.
    for (const type of USER_MOVES) window.addEventListener(type, stop, { capture: true, passive: true })
  }

  /** Left before the position was given back: what was saved is still right. */
  function leave() {
    if (stopWaiting) stopWaiting()
    else save()
  }

  onMounted(async () => {
    // A reload does not close the screens.
    window.addEventListener('pagehide', leave)
    const mountedKey = fullKey.value
    const saved = memory.get(mountedKey)
    // The lists know their width since they are mounted, and take their height on the next tick.
    if (saved) await nextTick()
    const element = container.element.value
    if (!element || fullKey.value !== mountedKey) return
    if (saved) restore(element, saved)
    else element.scrollTop = 0
  })

  watch(fullKey, () => {
    stopWaiting?.()
    if (container.element.value) container.element.value.scrollTop = 0
  }, { flush: 'post' })

  onBeforeUnmount(() => {
    window.removeEventListener('pagehide', leave)
    leave()
  })
}
