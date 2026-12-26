import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h, nextTick, useTemplateRef, type VNode } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { vi } from 'vitest'
import type { CatalogItem, CatalogSection, SectionKind } from '@/contracts'
import { provideScrollContainer } from '@/composables/useScrollContainer'
import { closeAccountData, openAccountData } from '@/stores/account-data'
import { useCatalogStore } from '@/stores/catalog'
import { getStorage } from '@/storage'

let resizeObservers: (() => void)[] = []
const size = { width: 0, height: 0 }

/** The test DOM has no layout: gives every element this size, without which a VirtualCollection stays empty. */
export function stubLayout(width: number, height: number) {
  resizeObservers = []
  Object.assign(size, { width, height })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resizeObservers.push(callback) }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  for (const [name, of] of [['clientWidth', 'width'], ['offsetWidth', 'width'], ['clientHeight', 'height'], ['offsetHeight', 'height']] as const) {
    vi.spyOn(HTMLElement.prototype, name, 'get').mockImplementation(() => size[of])
  }
  // Reports its position in the content, as a real list does while the page scrolls under it.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const scrolled = this.closest('main')?.scrollTop ?? 0
    const isRem = this.classList.contains('media-rem-probe')
    return new DOMRect(0, this.tagName === 'MAIN' ? 0 : -scrolled, isRem ? 16 : size.width, size.height)
  })
}

export async function resizeTo(width: number, height: number) {
  Object.assign(size, { width, height })
  resizeObservers.forEach((notify) => notify())
  await settle()
}

export async function scrollTo(top: number) {
  const main = document.querySelector('main')!
  main.scrollTop = top
  main.dispatchEvent(new Event('scroll'))
  await settle()
}

/** Also lets the clock move: Vue drops an event that is not newer than its listener. */
export async function settle() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 2))
  await nextTick()
}

/** A new session, with an account and a small catalog. */
export function openSession(items: Partial<Record<SectionKind, CatalogItem[]>> = {}, categories: CatalogSection['categories'] = []) {
  const pinia = createPinia()
  setActivePinia(pinia)
  closeAccountData()
  const account = getStorage().storage.saveAccount(
    { kind: 'xtream', server: 'http://provider.example', username: 'demo', password: 'zk-secret' }, { remember: true })
  openAccountData(account)
  const catalog = useCatalogStore()
  for (const kind of ['live', 'movie', 'series'] as const) {
    const list = items[kind] ?? []
    const data: CatalogSection = { kind, items: list, categories, orderByName: Uint32Array.from(list.keys()), fetchedAt: Date.now() }
    Object.assign(catalog.sections[kind], { status: 'ready', data })
  }
  return pinia
}

/** Mounts `render` inside a shell: a scrolling `<main>` and a router. */
export async function mountInShell(render: () => VNode | VNode[] | null, pinia = createPinia()): Promise<VueWrapper> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
  })
  const Shell = defineComponent({
    setup() {
      provideScrollContainer(useTemplateRef<HTMLElement>('main'))
      return () => h('main', { ref: 'main', tabindex: -1 }, render() ?? undefined)
    },
  })
  const wrapper = mount(Shell, { attachTo: document.body, global: { plugins: [pinia, router] } })
  await settle()
  return wrapper
}

export async function press(key: string, options: KeyboardEventInit = {}) {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
  await settle()
}

export function item(kind: SectionKind, id: string, extra: Partial<CatalogItem> = {}): CatalogItem {
  return { id, kind, title: `${kind} ${id}`, categoryId: '1', ...extra }
}
