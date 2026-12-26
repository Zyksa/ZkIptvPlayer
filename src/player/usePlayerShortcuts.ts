import { onScopeDispose } from 'vue'
import { hasOpenDialog } from '@/ui'

const LONG_JUMP_S = 60
const VOLUME_STEP = 0.1

export interface ShortcutActions {
  /** Seconds of a jump with the arrow keys. */
  seekStep(): number
  toggle(): void
  seekBy(seconds: number): void
  changeVolume(difference: number): void
  toggleMute(): void
  toggleFullscreen(): void
  /** Previous or next channel. */
  zap(direction: 1 | -1): void
  /** Closes the menu or side panel that is open. false: there was none. */
  closeMenu(): boolean
  /** false: the window was not in fullscreen. */
  leaveFullscreen(): boolean
  close(): void
}

const TEXT_FIELDS = 'textarea, select, [contenteditable=""], [contenteditable="true"], input:not([type="range"], [type="checkbox"], [type="radio"], [type="button"])'
/** What a focused control does with its own keys, as a browser or the ARIA patterns define it. */
const CONTROL_KEYS: [selector: string, keys: string[]][] = [
  ['button, summary, input:not([type="range"]), [role="button"], [role="switch"], [role="checkbox"]', [' ', 'Enter']],
  ['a[href]', ['Enter']],
  [
    'input[type="range"], input[type="radio"], [role="slider"], [role="tab"], [role="radio"], [role="option"], [role="listbox"], [role^="menuitem"], [role="menu"]',
    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'],
  ],
  ['[role="option"], [role="listbox"], [role^="menuitem"], [role="tab"], [role="radio"]', [' ', 'Enter']],
]

function belongsToControl({ target, key }: KeyboardEvent): boolean {
  if (!(target instanceof Element) || key === 'Escape') return false
  if (target.closest(TEXT_FIELDS)) return true
  return CONTROL_KEYS.some(([selector, keys]) => keys.includes(key) && target.closest(selector) !== null)
}

/** Listens on the window, so that the keys go on working wherever the focus went. */
export function usePlayerShortcuts(actions: ShortcutActions): void {
  function escape() {
    if (actions.closeMenu() || actions.leaveFullscreen()) return
    actions.close()
  }

  function find({ key, shiftKey }: KeyboardEvent): { run: () => void; repeats?: boolean } | null {
    const jump = shiftKey ? LONG_JUMP_S : actions.seekStep()
    switch (key.length === 1 ? key.toLowerCase() : key) {
      case ' ': return { run: actions.toggle }
      case 'ArrowLeft': return { run: () => actions.seekBy(-jump), repeats: true }
      case 'ArrowRight': return { run: () => actions.seekBy(jump), repeats: true }
      case 'ArrowUp': return { run: () => actions.changeVolume(VOLUME_STEP), repeats: true }
      case 'ArrowDown': return { run: () => actions.changeVolume(-VOLUME_STEP), repeats: true }
      case 'm': return { run: actions.toggleMute }
      case 'f': return { run: actions.toggleFullscreen }
      case 'PageUp': return { run: () => actions.zap(-1) }
      case 'PageDown': return { run: () => actions.zap(1) }
      case 'Escape': return { run: escape }
      default: return null
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
    if (hasOpenDialog() || belongsToControl(event)) return
    const shortcut = find(event)
    if (!shortcut) return
    event.preventDefault()
    if (!event.repeat || shortcut.repeats) shortcut.run()
  }

  window.addEventListener('keydown', onKeydown)
  onScopeDispose(() => window.removeEventListener('keydown', onKeydown))
}
