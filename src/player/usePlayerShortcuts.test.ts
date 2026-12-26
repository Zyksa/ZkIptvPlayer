// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope } from 'vue'
import { usePlayerShortcuts } from './usePlayerShortcuts'

const { dialog } = vi.hoisted(() => ({ dialog: { open: false } }))
vi.mock('@/ui', () => ({ hasOpenDialog: () => dialog.open }))

const actions = {
  seekStep: () => 15,
  toggle: vi.fn(), seekBy: vi.fn(), changeVolume: vi.fn(), toggleMute: vi.fn(), toggleFullscreen: vi.fn(), zap: vi.fn(),
  closeMenu: vi.fn(() => false), leaveFullscreen: vi.fn(() => false), close: vi.fn(),
}
let scope: EffectScope

beforeEach(() => {
  vi.clearAllMocks()
  dialog.open = false
  scope = effectScope()
  scope.run(() => usePlayerShortcuts(actions))
})
afterEach(() => {
  scope.stop()
  document.body.innerHTML = ''
})

function press(key: string, options: KeyboardEventInit = {}, target: EventTarget = document.body): boolean {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
  target.dispatchEvent(event)
  return event.defaultPrevented
}
function focusable(html: string): Element {
  document.body.innerHTML = html
  return document.body.firstElementChild!
}

it('knows every key of the player', () => {
  for (const key of [' ', 'm', 'F', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft']) expect(press(key), key).toBe(true)
  press('ArrowRight', { shiftKey: true })
  expect(actions.toggle).toHaveBeenCalledOnce()
  expect(actions.toggleMute).toHaveBeenCalledOnce()
  expect(actions.toggleFullscreen).toHaveBeenCalledOnce()
  expect(actions.zap.mock.calls).toEqual([[-1], [1]])
  expect(actions.changeVolume.mock.calls).toEqual([[0.1], [-0.1]])
  expect(actions.seekBy.mock.calls).toEqual([[-15], [60]])
  expect(press('a')).toBe(false)
  expect(press('f', { ctrlKey: true })).toBe(false)
})

it('leaves their keys to the focused controls', () => {
  expect(press(' ', {}, focusable('<button>Favori</button>'))).toBe(false)
  expect(press('m', {}, focusable('<button>Favori</button>'))).toBe(true)
  expect(press('ArrowLeft', {}, focusable('<input type="range">'))).toBe(false)
  expect(press(' ', {}, focusable('<input type="range">'))).toBe(true)
  expect(press('f', {}, focusable('<input type="search">'))).toBe(false)
  expect(press('ArrowDown', {}, focusable('<div role="menuitemradio" tabindex="0"></div>'))).toBe(false)
  expect(actions.toggle).toHaveBeenCalledOnce()
  expect(actions.seekBy).not.toHaveBeenCalled()
})

it('closes the menu, then the fullscreen, then the player', () => {
  actions.closeMenu.mockReturnValueOnce(true)
  press('Escape')
  expect(actions.leaveFullscreen).not.toHaveBeenCalled()
  actions.leaveFullscreen.mockReturnValueOnce(true)
  press('Escape')
  expect(actions.close).not.toHaveBeenCalled()
  press('Escape', {}, focusable('<input type="search">'))
  expect(actions.close).toHaveBeenCalledOnce()
})

it('stays out of the way of dialogs and handled keys, and repeats only jumps and volume', () => {
  dialog.open = true
  expect(press('Escape')).toBe(false)
  dialog.open = false
  const button = focusable('<button></button>')
  button.addEventListener('keydown', (event) => event.preventDefault())
  press('m', {}, button)
  expect(actions.toggleMute).not.toHaveBeenCalled()
  expect(press('f', { repeat: true })).toBe(true)
  expect(actions.toggleFullscreen).not.toHaveBeenCalled()
  press('ArrowRight', { repeat: true })
  expect(actions.seekBy).toHaveBeenCalledOnce()
  scope.stop()
  press('m')
  expect(actions.toggleMute).not.toHaveBeenCalled()
})
