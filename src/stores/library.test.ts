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
    expect(library.toggleInFolder(a.id, film(1)).isIn).toBe(true)
    expect(library.isInFolder(a.id, 'movie:1')).toBe(true)
    const undo = library.deleteFolder(a.id)
    expect(library.folders.map((folder) => folder.name)).toEqual(['B'])
    undo()
    undo()
    expect(library.folders.map((folder) => folder.name)).toEqual(['A', 'B'])
    expect(library.toggleInFolder(a.id, film(1)).isIn).toBe(false)
  })

  const itemsOf = (id: string) => library.folders.find((folder) => folder.id === id)?.items.map((item) => item.id)
  function folderOf(...ids: number[]) {
    const created = library.createFolder('Soirée')
    if (!created.ok) throw new Error('not created')
    for (const id of [...ids].reverse()) library.toggleInFolder(created.id, film(id))
    return created.id
  }

  it('puts a removed content back at the same place, and takes an added one out', () => {
    const id = folderOf(1, 2, 3)
    const removal = library.toggleInFolder(id, film(2))
    expect(removal.isIn).toBe(false)
    removal.undo()
    removal.undo()
    expect(itemsOf(id)).toEqual(['1', '2', '3'])
    const addition = library.toggleInFolder(id, film(4))
    addition.undo()
    addition.undo()
    expect(itemsOf(id)).toEqual(['1', '2', '3'])
  })

  it('creates a folder with its first content in one write', () => {
    const write = vi.spyOn(page.storage, 'saveData')
    const created = library.createFolder('Soirée', film(1))
    expect(write).toHaveBeenCalledTimes(1)
    if (!created.ok) throw new Error('not created')
    expect(itemsOf(created.id)).toEqual(['1'])
    created.undo()
    expect(library.folders).toEqual([])
  })

  it('keeps a new folder that received something else since', () => {
    const [full, empty] = [library.createFolder('A', film(1)), library.createFolder('B')]
    if (!full.ok || !empty.ok) throw new Error('not created')
    for (const { id } of [full, empty]) library.toggleInFolder(id, film(2))
    full.undo()
    empty.undo()
    expect(library.folders.map((folder) => folder.items.map((item) => item.id))).toEqual([['2'], ['2']])
  })
})

it('undoes in the account where it was done', () => {
  const first = page.activeAccount.value!
  const kept = library.createFolder('Enfants', film(1))
  if (!kept.ok) throw new Error('not created')
  const undos = [library.toggleInFolder(kept.id, film(1)).undo, library.setCategoryHidden('live', '12', true).undo]
  const created = library.createFolder('Soirée', film(1))
  if (created.ok) undos.push(created.undo)
  signIn(page, 'other')
  library.setCategoryHidden('live', '12', true)
  for (const undo of undos) undo()
  expect(library.hiddenCategories.live).toEqual(['12'])
  expect(page.storage.loadData(first.id)).toMatchObject({ folders: [{ name: 'Enfants', items: [{ id: '1' }] }], hiddenCategories: { live: [] } })
})

describe('two tabs', () => {
  it('does not announce what an account erased in the other tab cannot keep', async () => {
    const folder = library.createFolder('Soirée')
    const file = localStorage.getItem('zkplayer.accounts')!
    localStorage.setItem('zkplayer.accounts', JSON.stringify({ ...JSON.parse(file), accounts: [] }))
    expect(library.toggleFavorite(film(1))).toEqual({ ok: false, reason: 'gone' })
    expect(library.createFolder('Enfants')).toEqual({ ok: false, reason: 'gone' })
    if (folder.ok) expect(library.renameFolder(folder.id, 'Autre')).toEqual({ ok: false, reason: 'gone' })
  })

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

it('undoes the hiding of a provider folder, unless it was changed since', () => {
  for (const id of ['1', '2', '3']) library.setCategoryHidden('live', id, true)
  library.setCategoryHidden('live', '2', false).undo()
  expect(library.hiddenCategories.live).toEqual(['1', '2', '3'])
  const shown = library.setCategoryHidden('live', '2', false)
  library.setCategoryHidden('live', '2', true)
  shown.undo()
  expect(library.hiddenCategories.live).toEqual(['1', '3', '2'])
  // Nothing changed: there is nothing to undo.
  library.setCategoryHidden('live', '1', true).undo()
  expect(library.hiddenCategories.live).toEqual(['1', '3', '2'])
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
