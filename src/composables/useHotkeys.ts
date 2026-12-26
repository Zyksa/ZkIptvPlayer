import { onBeforeUnmount, onMounted } from 'vue'
import { hasOpenDialog } from '@/ui'

/** Runs unless something closer to the user already handled the key. Return false to leave the key alone. */
export type Hotkeys = Partial<Record<'search' | 'escape' | 'fullscreen', () => boolean | void>>

const TEXT_FIELD = 'input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select, [contenteditable]'

function actionOf(event: KeyboardEvent): keyof Hotkeys | null {
  const isTyping = (event.target as Element | null)?.closest?.(TEXT_FIELD) != null
  if (event.altKey) return null
  if (event.ctrlKey || event.metaKey) return event.key.toLowerCase() === 'k' && !event.shiftKey ? 'search' : null
  if (event.key === 'F11') return 'fullscreen'
  if (isTyping) return null
  // Shift is not looked at: on a French keyboard, "/" needs it.
  if (event.key === '/') return 'search'
  return event.key === 'Escape' ? 'escape' : null
}

/** Shortcuts that work everywhere. They stay quiet behind a dialog. */
export function useHotkeys(hotkeys: Hotkeys): void {
  function onKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing || hasOpenDialog()) return
    const action = actionOf(event)
    if (action && hotkeys[action] && hotkeys[action]() !== false) event.preventDefault()
  }
  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
}
