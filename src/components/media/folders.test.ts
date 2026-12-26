// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, ref, type VNode } from 'vue'
import type { VueWrapper } from '@vue/test-utils'
import { useFolderPicker } from '@/composables/useFolderPicker'
import { toSavedMedia } from '@/domain/media'
import { configureCatalog } from '@/stores/catalog'
import { useLibraryStore } from '@/stores/library'
import { toasts, useToast } from '@/ui/toast'
import CategoryPicker from './CategoryPicker.vue'
import GlobalDialogs from './GlobalDialogs.vue'
import { item, mountInShell, openSession, settle, stubLayout } from './test-support'

vi.mock('@/platform', () => ({ getPlatform: vi.fn(() => ({ vlc: null })) }))

const film = item('movie', '1', { title: 'Nosferatu' })
let wrapper: VueWrapper
let pinia: ReturnType<typeof openSession>

const show = async (render: () => VNode) => { wrapper = await mountInShell(render, pinia) }
const texts = (selector: string) => [...document.querySelectorAll(selector)].map((element) => element.textContent!.trim())
async function click(element: Element | null | undefined) {
  (element as HTMLElement).click()
  await settle()
}
async function type(value: string) {
  const input = document.querySelector<HTMLInputElement>('input:not([type="checkbox"])')!
  input.value = value
  input.dispatchEvent(new Event('input'))
  await settle()
}

const names = ['HORREUR', 'Comédies', ...Array.from({ length: 14 }, (_, index) => `Dossier ${index + 3}`)]

beforeEach(() => {
  localStorage.clear()
  stubLayout(240, 900)
  pinia = openSession({ movie: [film] }, names.map((name, index) => ({ id: String(index + 1), name, count: index })))
  configureCatalog({ hiddenCategories: () => useLibraryStore().hiddenCategories, favoriteKeys: () => [], showEpg: () => true })
})
afterEach(() => {
  useFolderPicker().close()
  wrapper.unmount()
  for (const toast of [...toasts]) useToast().dismiss(toast.id)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('FolderPickerDialog', () => {
  const submit = async () => {
    document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }))
    await settle()
  }

  it('creates a folder with the content in it, and undoes both', async () => {
    const library = useLibraryStore()
    await show(() => h(GlobalDialogs))
    useFolderPicker().open(toSavedMedia(film))
    await settle()
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Nosferatu')

    await submit()
    expect(document.querySelector('.ui-field-error')!.textContent).toBe('Donnez un nom au dossier.')
    await type('Soirées')
    expect(document.querySelector('.ui-field-error')).toBeNull()
    await submit()
    expect(library.folders).toMatchObject([{ name: 'Soirées', items: [{ key: 'movie:1' }] }])
    expect(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    expect(toasts[0].message).toBe('Ajouté à Soirées : Nosferatu')

    await type('soirées')
    await submit()
    expect(document.querySelector('.ui-field-error')!.textContent).toBe('Vous avez déjà un dossier de ce nom.')

    toasts[0].action!.run()
    expect(library.folders).toEqual([])
  })

  it('ticks several folders, each with its own way back', async () => {
    const library = useLibraryStore()
    library.createFolder('Soirées')
    library.createFolder('Enfants')
    await show(() => h(GlobalDialogs))
    useFolderPicker().open(toSavedMedia(film))
    await settle()
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    for (const box of boxes()) await click(box)
    expect(library.folders.map((folder) => folder.items.length)).toEqual([1, 1])
    expect(toasts.map((toast) => toast.message)).toEqual(['Ajouté à Soirées : Nosferatu', 'Ajouté à Enfants : Nosferatu'])
    toasts[0].action!.run()
    await settle()
    expect(boxes().map((box) => box.checked)).toEqual([false, true])
  })
})

describe('CategoryPicker', () => {
  const chosen = ref<string | null>(null)
  const render = (variant: 'column' | 'menu') => () => h(CategoryPicker, {
    kind: 'movie', variant, modelValue: chosen.value, 'onUpdate:modelValue': (id: string | null) => { chosen.value = id },
  })
  const row = (name: string) => [...document.querySelectorAll('.category-row .ui-item')].find((element) => element.textContent!.includes(name))
  beforeEach(() => { chosen.value = null })

  it('chooses a folder', async () => {
    await show(render('column'))
    expect(row('Tous')!.getAttribute('aria-current')).toBe('true')
    await click(row('HORREUR'))
    expect(chosen.value).toBe('1')
    expect(row('HORREUR')!.getAttribute('aria-current')).toBe('true')
  })

  it('filters without accents, and says when nothing matches', async () => {
    await show(render('column'))
    await type('COMEDIE')
    expect(texts('.category-row .ui-item-label')).toEqual(['Comédies'])
    await type('zzz')
    expect(document.querySelector('[role="status"]')!.textContent).toBe('Aucun dossier ne contient « zzz ».')
  })

  it('has no filter up to 15 folders', async () => {
    useLibraryStore().setCategoryHidden('movie', '1', true)
    await show(render('column'))
    expect(document.querySelector('input')).toBeNull()
  })

  it('hides the chosen folder, goes back to "Tous", then shows it again', async () => {
    chosen.value = '1'
    await show(render('column'))
    await click(document.querySelector('[aria-label="Masquer HORREUR"]'))
    expect(chosen.value).toBeNull()
    expect(row('HORREUR')).toBeUndefined()
    expect(toasts[0].message).toBe('Dossier masqué : HORREUR')

    const toggle = document.querySelector('.category-row-toggle')!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await click(toggle)
    await click(document.querySelector('[aria-label="Réafficher HORREUR"]'))
    expect(useLibraryStore().hiddenCategories.movie).toEqual([])
    expect(document.querySelector('.category-row-toggle')).toBeNull()
  })

  it('offers the same list in a dialog, which closes on a choice', async () => {
    await show(render('menu'))
    const opener = document.querySelector('.category-menu-button')!
    expect(opener.textContent).toContain('Tous les dossiers')
    await click(opener)
    await click(document.querySelector('[role="dialog"] [aria-label="Masquer Comédies"]'))
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    await click([...document.querySelectorAll('[role="dialog"] .ui-item')].find((element) => element.textContent!.includes('HORREUR')))
    expect(opener.textContent).toContain('HORREUR')
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
  })
})
