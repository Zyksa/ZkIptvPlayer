// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, type LibraryStore } from '@/contracts'
import { MAX_FAVORITES } from '@/storage'
import { media, openPage, signIn, type Page } from './test-support'

vi.mock('@/platform', () => ({ getPlatform: vi.fn() }))
vi.mock('@/provider', () => ({ resolveStreamUrl: vi.fn() }))

let page: Page
let library: LibraryStore
beforeEach(async () => {
  localStorage.clear()
  page = await openPage()
  signIn(page)
  library = page.useLibraryStore()
  return () => page.closeAccountData()
})
const film = (id: number | string) => media('movie', String(id))

/** Another tab wrote `change`, then the browser tells this one. */
function otherTab(change: (data: ReturnType<Page['storage']['loadData']>) => void, notify = true) {
  const key = `zkplayer.data.${page.activeAccount.value!.id}`
  const data = page.storage.loadData(page.activeAccount.value!.id)
  change(data)
  localStorage.setItem(key, JSON.stringify(data))
  if (notify) window.dispatchEvent(new StorageEvent('storage', { key }))
}

describe('favorites', () => {
  it('adds, removes and puts back at the same place', () => {
    for (const id of [1, 2, 3]) library.toggleFavorite(film(id))
    const removal = library.toggleFavorite(film(2))
    expect(removal).toMatchObject({ ok: true, favorite: false })
    expect(library.isFavorite('movie:2')).toBe(false)
    if (removal.ok) removal.undo()
    expect(library.favorites.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(library.isFavorite('movie:2')).toBe(true)
  })

  it('refuses one too many instead of dropping the oldest', () => {
    page.changeActiveData((data) => ({ ...data, favorites: Array.from({ length: MAX_FAVORITES }, (_, id) => film(id)) }))
    expect(library.toggleFavorite(film('new'))).toEqual({ ok: false, reason: 'full' })
    expect(library.favorites).toHaveLength(MAX_FAVORITES)
    expect(library.isFavorite(`movie:${MAX_FAVORITES - 1}`)).toBe(true)
    expect(library.toggleFavorite(film(0))).toMatchObject({ ok: true, favorite: false })
  })
})

describe('folders', () => {
  it('explains a refused name, on creation and on renaming', () => {
    const created = library.createFolder('  Soirées ')
    expect(library.createFolder('soirées')).toEqual({ ok: false, reason: 'duplicate' })
    expect(library.createFolder('  ')).toEqual({ ok: false, reason: 'empty' })
    const other = library.createFolder('Enfants')
    if (!created.ok || !other.ok) throw new Error('not created')
    expect(library.renameFolder(other.id, 'SOIRÉES')).toEqual({ ok: false, reason: 'duplicate' })
    expect(library.renameFolder(created.id, 'SOIRÉES')).toEqual({ ok: true })
    expect(library.folders.map((folder) => folder.name)).toEqual(['SOIRÉES', 'Enfants'])
  })

  it('deletes the folder asked for, and restores it with its content', () => {
    const [a, b] = ['A', 'B'].map((name) => library.createFolder(name))
    if (!a.ok || !b.ok) throw new Error('not created')
    expect(library.toggleInFolder(a.id, film(1))).toBe(true)
    expect(library.isInFolder(a.id, 'movie:1')).toBe(true)
    const undo = library.deleteFolder(a.id)
    expect(library.folders.map((folder) => folder.name)).toEqual(['B'])
    undo()
    undo()
    expect(library.folders.map((folder) => folder.name)).toEqual(['A', 'B'])
    expect(library.toggleInFolder(a.id, film(1))).toBe(false)
  })
})

describe('two tabs', () => {
  it('shows what the other tab changed', () => {
    otherTab((data) => { data.favorites = [film(9)] })
    expect(library.isFavorite('movie:9')).toBe(true)
  })

  it('does not erase what the other tab wrote, even before hearing about it', () => {
    otherTab((data) => { data.favorites = [film(9)] }, false)
    library.toggleFavorite(film(1))
    expect(library.favorites.map((item) => item.id)).toEqual(['1', '9'])
  })
})

it('hides provider folders, exports and imports', () => {
  library.setCategoryHidden('live', '12', true)
  library.setCategoryHidden('live', '12', true)
  library.toggleFavorite(film(1))
  expect(library.hiddenCategories.live).toEqual(['12'])
  const file = library.exportData()
  expect(file).not.toContain('zk-secret')

  signIn(page, 'other')
  expect(library.favorites).toEqual([])
  library.importData(file)
  expect(library.isFavorite('movie:1')).toBe(true)
  library.setCategoryHidden('live', '12', false)
  expect(library.hiddenCategories.live).toEqual([])
  expect(() => library.importData('{}')).toThrow(expect.objectContaining({ name: new AppError('unknown').name }))
})

it('keeps the lists identical when only playback was saved', () => {
  library.toggleFavorite(film(1))
  const before = library.favorites
  page.useHistoryStore().recordStart(film(2))
  expect(library.favorites).toBe(before)
})

it('goes on working with a full storage', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError') })
  expect(library.toggleFavorite(film(1))).toMatchObject({ ok: true })
  expect(library.isFavorite('movie:1')).toBe(true)
  write.mockRestore()
})
