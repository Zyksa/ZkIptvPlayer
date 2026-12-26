// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import UiMenu from './UiMenu.vue'
import type { MenuItem } from './types'

const items: MenuItem[] = [
  { id: 'start', label: 'Depuis le début' },
  { id: 'page', label: 'Voir la fiche' },
  { id: 'vlc', label: 'Ouvrir dans VLC', disabled: true },
  { id: 'slow', label: '0,5×', group: 'Vitesse', kind: 'radio', checked: false },
  { id: 'normal', label: 'Normale', group: 'Vitesse', kind: 'radio', checked: true },
  { id: 'remove', label: 'Écarter', separated: true, danger: true },
]

const onListKeydown = vi.fn()
const onListClick = vi.fn()
let wrapper: ReturnType<typeof mountMenu>

function mountMenu() {
  // Wrapped like a card in a grid that has its own arrow keys.
  return mount({
    components: { UiMenu },
    setup: () => ({ items, onListKeydown, onListClick }),
    emits: ['select'],
    template: `
      <div @keydown="onListKeydown" @click="onListClick">
        <UiMenu label="Autres actions" :items="items" @select="$emit('select', $event)">
          <template #trigger="{ props }"><button id="trigger" v-bind="props">Plus</button></template>
        </UiMenu>
        <button id="after">Après</button>
      </div>`,
  }, { attachTo: document.body })
}

const trigger = () => document.querySelector<HTMLElement>('#trigger')!
const menu = () => document.querySelector('[role="menu"]')
const focused = () => document.activeElement?.textContent?.trim()
// Also lets the clock move: Vue drops an event that is not newer than its listener.
const settle = async () => {
  await nextTick()
  await new Promise((resolve) => setTimeout(resolve, 2))
}

async function press(key: string) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  document.activeElement!.dispatchEvent(event)
  await settle()
  return event
}

beforeEach(() => {
  wrapper = mountMenu()
  trigger().focus()
})
afterEach(() => {
  wrapper.unmount()
  vi.clearAllMocks()
  vi.useRealTimers()
})

describe('UiMenu', () => {
  it('describes the trigger, closed then open', async () => {
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    trigger().click()
    await settle()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(trigger().getAttribute('aria-controls')).toBe(menu()!.id)
    expect(menu()!.getAttribute('aria-label')).toBe('Autres actions')
    expect(focused()).toBe('Depuis le début')
  })

  it('opens on the first or the last item with the arrows', async () => {
    await press('ArrowUp')
    expect(focused()).toBe('Écarter')
    await press('Escape')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger())
    await press('ArrowDown')
    expect(focused()).toBe('Depuis le début')
  })

  it('moves with the arrows, Home and End, and wraps around', async () => {
    await press('ArrowDown')
    await press('ArrowDown')
    expect(focused()).toBe('Voir la fiche')
    await press('End')
    expect(focused()).toBe('Écarter')
    await press('ArrowDown')
    expect(focused()).toBe('Depuis le début')
    await press('ArrowUp')
    expect(focused()).toBe('Écarter')
    await press('Home')
    expect(focused()).toBe('Depuis le début')
  })

  it('jumps to an item from its first letters, accents or not', async () => {
    await press('ArrowDown')
    await press('e')
    expect(focused()).toBe('Écarter')
    vi.useFakeTimers({ now: Date.now() + 5_000, toFake: ['Date'] })
    await press('v')
    expect(focused()).toBe('Voir la fiche')
  })

  it('emits the choice, closes and gives the focus back', async () => {
    await press('ArrowDown')
    ;(document.activeElement as HTMLElement).click()
    await settle()
    expect(wrapper.emitted('select')).toEqual([['start']])
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('ignores a disabled item', async () => {
    trigger().click()
    await settle()
    document.querySelector<HTMLElement>('[aria-disabled="true"]')!.click()
    await settle()
    expect(wrapper.emitted('select')).toBeUndefined()
    expect(menu()).not.toBeNull()
  })

  it('groups choices and says which one is on', async () => {
    trigger().click()
    await settle()
    const group = document.querySelector('[role="group"]')!
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)!.textContent).toBe('Vitesse')
    expect([...group.querySelectorAll('[role="menuitemradio"]')].map((item) => item.getAttribute('aria-checked')))
      .toEqual(['false', 'true'])
  })

  it('lets Tab leave from the trigger', async () => {
    await press('ArrowDown')
    const event = await press('Tab')
    expect(event.defaultPrevented).toBe(false)
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('keeps its keys and clicks away from the list around it', async () => {
    trigger().click()
    await settle()
    onListClick.mockClear()
    await press('ArrowDown')
    await press('Escape')
    trigger().click()
    await settle()
    onListClick.mockClear()
    ;(document.activeElement as HTMLElement).click()
    expect(onListKeydown).not.toHaveBeenCalled()
    expect(onListClick).not.toHaveBeenCalled()
  })

  it('closes on a press elsewhere', async () => {
    trigger().click()
    await settle()
    document.querySelector('#after')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await settle()
    expect(menu()).toBeNull()
  })
})
