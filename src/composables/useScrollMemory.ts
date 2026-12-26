import { computed, nextTick, onBeforeUnmount, onMounted, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { activeAccount } from '@/stores/account-data'
import { useScrollContainer, type ListPosition } from './useScrollContainer'

interface Saved { top: number; list?: { id: string; position: ListPosition } }

/** What was loaded late may still make the page long enough. After that, the screen stays where it is. */
const MAX_WAIT_MS = 5_000
const MAX_SAVED = 100
const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

const memory = new Map<string, Saved>()

/**
 * Gives a screen its scroll position back, and goes to the top whenever `key` changes while it is open.
 * The key names what is on screen: `films?dossier=12&tri=name_asc`. Every screen of the shell calls it,
 * even without a list: they share one scrolling element, and a new screen has to start at the top.
 */
export function useScrollMemory(key: MaybeRefOrGetter<string>): void {
  const container = useScrollContainer()
  // Two accounts can have a folder with the same id.
  const fullKey = computed(() => `${activeAccount.value?.id ?? ''}|${toValue(key)}`)
  /** Set while a position is still to be given back. */
  let stopWaiting: (() => void) | null = null

  function save() {
    const element = container.element.value
    if (!element) return
    const saved: Saved = { top: element.scrollTop }
    for (const list of container.lists) {
      const position = list.position()
      if (position) saved.list = { id: list.id, position }
    }
    memory.delete(fullKey.value)
    memory.set(fullKey.value, saved)
    if (memory.size > MAX_SAVED) memory.delete(memory.keys().next().value!)
  }

  /** `last`: waiting is over, take the closest position. */
  function apply(element: HTMLElement, saved: Saved, last: boolean): boolean {
    const { list } = saved
    const known = list && [...container.lists].find(({ id }) => id === list.id)
    const top = known ? known.restore(list.position) : list && !last ? null : saved.top
    if (top === null && !last) return false
    if (!list && !last && saved.top > element.scrollHeight - element.clientHeight + 1) return false
    element.scrollTop = top ?? saved.top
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

  onMounted(async () => {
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
    // Left before the position was given back: what was saved is still right.
    if (stopWaiting) stopWaiting()
    else save()
  })
}
