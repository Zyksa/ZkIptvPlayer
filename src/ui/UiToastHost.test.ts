// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import UiToastHost from './UiToastHost.vue'
import { toasts, useToast } from './toast'

const { show, undo, dismiss } = useToast()
const messages = () => toasts.map((toast) => toast.message)
let host: ReturnType<typeof mount>

beforeEach(() => {
  vi.useFakeTimers()
  host = mount(UiToastHost, { attachTo: document.body })
})
afterEach(() => {
  for (const toast of [...toasts]) dismiss(toast.id)
  host.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

const ctrlZ = (target: EventTarget = document.body) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))

describe('notifications', () => {
  it('announces information and errors in regions that already exist', async () => {
    expect(document.querySelectorAll('[role="status"], [role="alert"]')).toHaveLength(2)
    show({ message: 'Catalogue à jour' })
    show({ message: 'VLC ne répond pas', tone: 'error' })
    await nextTick()
    expect(document.querySelector('[role="status"]')!.textContent).toContain('Catalogue à jour')
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('VLC ne répond pas')
  })

  it('cancels from the button, once', async () => {
    const run = vi.fn()
    undo('Ajouté à Soirées', run)
    await nextTick()
    // Vue drops an event that is not newer than its listener, and this clock is frozen.
    vi.advanceTimersByTime(1)
    const button = [...document.querySelectorAll('button')].find((item) => item.textContent!.trim() === 'Annuler')!
    button.click()
    button.click()
    expect(run).toHaveBeenCalledTimes(1)
    expect(toasts).toHaveLength(0)
  })

  it('cancels with Ctrl+Z, except while typing', () => {
    const run = vi.fn()
    undo('Retiré des favoris', run)
    show({ message: 'Catalogue à jour' })
    const field = document.body.appendChild(document.createElement('input'))
    ctrlZ(field)
    expect(run).not.toHaveBeenCalled()
    ctrlZ()
    expect(run).toHaveBeenCalledTimes(1)
    expect(messages()).toEqual(['Catalogue à jour'])
  })

  it('leaves more time to act than to read, and waits while the pointer is over it', async () => {
    show({ message: 'Catalogue à jour' })
    undo('Ajouté à Soirées', () => {})
    vi.advanceTimersByTime(5_000)
    expect(messages()).toEqual(['Ajouté à Soirées'])
    const area = document.querySelector('.ui-toasts')!
    area.dispatchEvent(new Event('pointerenter'))
    vi.advanceTimersByTime(60_000)
    expect(messages()).toEqual(['Ajouté à Soirées'])
    area.dispatchEvent(new Event('pointerleave'))
    vi.advanceTimersByTime(5_000)
    expect(messages()).toEqual([])
  })

  it('replaces a repeated message and never shows more than three', () => {
    for (const message of ['A', 'B', 'A', 'C', 'D']) show({ message })
    expect(messages()).toEqual(['A', 'C', 'D'])
  })
})
