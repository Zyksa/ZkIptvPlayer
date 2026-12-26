// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, ref, shallowRef } from 'vue'
import type { VueWrapper } from '@vue/test-utils'
import { useScrollMemory } from '@/composables/useScrollMemory'
import VirtualCollection from './VirtualCollection.vue'
import { MEDIA_LIST, POSTER_GRID, type CollectionSizing } from './collection-layout'
import { mountInShell, press, resizeTo, scrollTo, settle, stubLayout } from './test-support'

vi.mock('@/platform', () => ({ getPlatform: vi.fn() }))

const numbers = (count: number) => Array.from({ length: count }, (_, index) => `n${index + 1}`)
const items = shallowRef<string[]>([])
const sizing = shallowRef<CollectionSizing>(POSTER_GRID)
const loading = ref(false)
let wrapper: VueWrapper

const Screen = {
  props: { memory: { type: String, required: true } },
  setup(props: { memory: string }) {
    useScrollMemory(() => props.memory)
    return () => h(VirtualCollection<string>, {
      items: items.value, itemKey: (item: string) => item, label: 'Films', sizing: sizing.value, loading: loading.value,
    }, {
      default: ({ item, tabindex }: { item: string; tabindex: number }) => [
        h('a', { href: `#${item}`, tabindex }, item),
        h('button', { type: 'button', tabindex }, `Lire ${item}`),
      ],
    })
  },
}
const memory = ref<string | null>('films')

const main = () => document.querySelector('main')!
const cards = () => [...document.querySelectorAll<HTMLElement>('li')]
const focused = () => document.activeElement?.textContent
const firstLink = () => document.querySelector<HTMLElement>('li a')!

beforeEach(async () => {
  stubLayout(860, 664)
  memory.value = 'films'
  sizing.value = POSTER_GRID
  loading.value = false
  items.value = numbers(200_000)
  wrapper = await mountInShell(() => (memory.value === null ? null : h(Screen, { memory: memory.value })))
})
afterEach(() => {
  wrapper.unmount()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a list of 200,000 items', () => {
  it('only draws the visible ones, wherever it is scrolled', async () => {
    expect(cards()[0].textContent).toContain('n1')
    const height = Number.parseFloat(document.querySelector('ul')!.style.height)
    for (let part = 0; part <= 20; part++) {
      await scrollTo((height * part) / 20)
      expect(cards().length).toBeGreaterThan(0)
      expect(cards().length).toBeLessThan(200)
    }
    expect(cards().at(-1)!.textContent).toContain('n200000')
  })

  it('tells the position and the total', () => {
    const list = document.querySelector('ul')!
    expect(list.getAttribute('aria-label')).toBe('Films')
    expect(cards()[4].getAttribute('aria-posinset')).toBe('5')
    expect(cards()[4].getAttribute('aria-setsize')).toBe('200000')
  })

  it('reaches item 150,000 with the keyboard', async () => {
    firstLink().focus()
    await press('End')
    expect(focused()).toBe('n200000')
    for (let i = 0; i < 5; i++) await press('PageUp', { shiftKey: true })
    expect(focused()).toBe('n150000')
    expect(cards().length).toBeLessThan(200)
    await press('Home')
    expect(focused()).toBe('n1')
    expect(main().scrollTop).toBe(0)
  })

  it('moves by card, row and page', async () => {
    firstLink().focus()
    await press('ArrowRight')
    expect(focused()).toBe('n2')
    await press('ArrowDown')
    expect(focused()).toBe('n8')
    await press('PageDown')
    expect(focused()).toBe('n20')
    await press('ArrowUp')
    await press('ArrowLeft')
    expect(focused()).toBe('n13')
  })

  it('leaves shortcuts alone', async () => {
    firstLink().focus()
    await press('ArrowRight', { altKey: true })
    expect(focused()).toBe('n1')
  })

  it('lets Tab stop on one card only, the one in use or the first visible', async () => {
    const stops = () => [...document.querySelectorAll('li [tabindex="0"]')].map((element) => element.textContent)
    expect(stops()).toEqual(['n1', 'Lire n1'])
    firstLink().focus()
    await press('ArrowRight')
    expect(stops()).toEqual(['n2', 'Lire n2'])
    ;(document.activeElement as HTMLElement).blur()
    await scrollTo(100_000)
    expect(stops()).toHaveLength(2)
    expect(stops()).not.toContain('n2')
  })

  it('keeps the focused card when the wheel scrolls far away', async () => {
    firstLink().focus()
    await scrollTo(1_000_000)
    expect(focused()).toBe('n1')
  })
})

describe('changes', () => {
  it('gives the focus to the next card when the focused one is removed', async () => {
    items.value = numbers(5)
    await settle()
    firstLink().focus()
    await press('ArrowRight')
    items.value = items.value.filter((item) => item !== 'n2')
    await settle()
    expect(focused()).toBe('n3')
    items.value = []
    await settle()
    expect(document.activeElement).toBe(main())
  })

  it('stays on the same item when the number of columns changes', async () => {
    await scrollTo(500_000)
    const first = () => Number(cards().find((card) => Number.parseFloat(card.style.top) + Number.parseFloat(card.style.height) > main().scrollTop)!.dataset.index)
    const before = first()
    await resizeTo(400, 664)
    await scrollTo(main().scrollTop)
    expect(Math.abs(first() - before)).toBeLessThan(6)
  })

  it('shows skeletons only while an empty list is loading', async () => {
    items.value = []
    loading.value = true
    await settle()
    expect(document.querySelector('[aria-busy="true"] .ui-skeleton')).not.toBeNull()
    expect(document.querySelector('ul')).toBeNull()
    items.value = numbers(3)
    await settle()
    expect(document.querySelector('[aria-busy]')).toBeNull()
    expect(cards()).toHaveLength(3)
  })
})

describe('useScrollMemory', () => {
  it('goes back to the same item, even with another width', async () => {
    await scrollTo(500_123)
    memory.value = null
    await settle()
    main().scrollTop = 0
    memory.value = 'films'
    await settle()
    expect(main().scrollTop).toBeCloseTo(500_123, 0)
  })

  it('starts at the top on another screen, and when the folder changes', async () => {
    await scrollTo(5_000)
    memory.value = null
    await settle()
    memory.value = 'series'
    await settle()
    expect(main().scrollTop).toBe(0)
    await scrollTo(3_000)
    memory.value = 'series?dossier=2'
    await settle()
    expect(main().scrollTop).toBe(0)
  })

  it('waits for a list that is not loaded yet, unless the user moves', async () => {
    await scrollTo(40_000)
    memory.value = null
    await settle()
    items.value = []
    memory.value = 'films'
    await settle()
    items.value = numbers(5_000)
    await vi.waitFor(() => expect(main().scrollTop).toBe(40_000))

    memory.value = null
    await settle()
    items.value = []
    main().scrollTop = 0
    memory.value = 'films'
    await settle()
    window.dispatchEvent(new Event('wheel'))
    items.value = numbers(5_000)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(main().scrollTop).toBe(0)
  })

  it('restores a list as rows too', async () => {
    sizing.value = MEDIA_LIST
    memory.value = 'tv'
    await settle()
    await scrollTo(66 * 1_000)
    memory.value = null
    await settle()
    memory.value = 'tv'
    await settle()
    expect(main().scrollTop).toBe(66 * 1_000)
  })
})
