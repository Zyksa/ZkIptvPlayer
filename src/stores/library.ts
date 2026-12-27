import { computed } from 'vue'
import { defineStore } from 'pinia'
import type { AccountData, CustomFolder, MediaKey, SavedMedia, SectionKind } from '@/contracts'
import { hashText } from '@/domain/ids'
import { MAX_FAVORITES, cleanFolderName } from '@/storage'
import {
  activeAccount, activeData, changeAccountData, changeActiveData, exportActiveData, importActiveData,
} from './account-data'

type FavoriteResult = { ok: true; favorite: boolean; undo: () => void } | { ok: false; reason: 'full' | 'gone' }
type NameProblem = { ok: false; reason: 'empty' | 'duplicate' | 'gone' }
type CreatedFolder = { ok: true; id: string; undo: () => void } | NameProblem

const hasKey = (items: readonly SavedMedia[], key: MediaKey) => items.some((item) => item.key === key)
const without = (items: readonly SavedMedia[], key: MediaKey) => items.filter((item) => item.key !== key)

function insertAt<T>(items: readonly T[], index: number, item: T): T[] {
  return [...items.slice(0, index), item, ...items.slice(index)]
}

function checkName(folders: readonly CustomFolder[], input: string, exceptId?: string): { ok: true; name: string } | NameProblem {
  const name = cleanFolderName(input)
  if (!name) return { ok: false, reason: 'empty' }
  const lower = name.toLocaleLowerCase()
  const taken = folders.some((folder) => folder.id !== exceptId && folder.name.toLocaleLowerCase() === lower)
  return taken ? { ok: false, reason: 'duplicate' } : { ok: true, name }
}

export const useLibraryStore = defineStore('library', () => {
  const favorites = computed(() => activeData.value.favorites)
  const folders = computed(() => activeData.value.folders)
  const hiddenCategories = computed<Record<SectionKind, readonly string[]>>(() => activeData.value.hiddenCategories)

  // Every card asks these two questions on each render.
  const favoriteKeys = computed(() => new Set(favorites.value.map((item) => item.key)))
  const folderKeys = computed(() =>
    new Map(folders.value.map((folder) => [folder.id, new Set(folder.items.map((item) => item.key))])))

  function isFavorite(key: MediaKey): boolean {
    return favoriteKeys.value.has(key)
  }

  function isInFolder(folderId: string, key: MediaKey): boolean {
    return folderKeys.value.get(folderId)?.has(key) ?? false
  }

  function toggleFavorite(media: SavedMedia): FavoriteResult {
    const accountId = activeAccount.value?.id
    let result: FavoriteResult = { ok: false, reason: 'gone' }
    if (!accountId) return result
    changeAccountData(accountId, (data) => {
      const index = data.favorites.findIndex((item) => item.key === media.key)
      if (index >= 0) {
        const removed = data.favorites[index]
        result = { ok: true, favorite: false, undo: () => restoreFavorite(accountId, index, removed) }
        return { ...data, favorites: without(data.favorites, media.key) }
      }
      // Saving a longer list would silently drop the oldest one.
      if (data.favorites.length >= MAX_FAVORITES) {
        result = { ok: false, reason: 'full' }
        return data
      }
      result = { ok: true, favorite: true, undo: () => removeFavorite(accountId, media.key) }
      return { ...data, favorites: [media, ...data.favorites] }
    })
    return result
  }

  function restoreFavorite(accountId: string, index: number, media: SavedMedia) {
    changeAccountData(accountId, (data) =>
      hasKey(data.favorites, media.key) || data.favorites.length >= MAX_FAVORITES
        ? data
        : { ...data, favorites: insertAt(data.favorites, index, media) })
  }

  function removeFavorite(accountId: string, key: MediaKey) {
    changeAccountData(accountId, (data) =>
      hasKey(data.favorites, key) ? { ...data, favorites: without(data.favorites, key) } : data)
  }

  function changeFolder(data: AccountData, id: string, change: (folder: CustomFolder) => Partial<CustomFolder>): AccountData {
    return {
      ...data,
      folders: data.folders.map((folder) =>
        folder.id === id ? { ...folder, ...change(folder), updatedAt: Date.now() } : folder),
    }
  }

  function createFolder(input: string, firstItem?: SavedMedia): CreatedFolder {
    const accountId = activeAccount.value?.id
    let result: CreatedFolder = { ok: false, reason: 'gone' }
    if (!accountId) return result
    changeAccountData(accountId, (data) => {
      const checked = checkName(data.folders, input)
      if (!checked.ok) {
        result = checked
        return data
      }
      const now = Date.now()
      const id = `f${hashText(`${checked.name}|${now}`)}`
      result = { ok: true, id, undo: () => undoCreation(accountId, id, firstItem?.key) }
      return { ...data, folders: [...data.folders, { id, name: checked.name, items: firstItem ? [firstItem] : [], createdAt: now, updatedAt: now }] }
    })
    return result
  }

  function undoCreation(accountId: string, id: string, firstKey?: MediaKey) {
    changeAccountData(accountId, (data) => {
      const folder = data.folders.find((entry) => entry.id === id)
      if (!folder) return data
      if (folder.items.every((item) => item.key === firstKey)) return { ...data, folders: data.folders.filter((entry) => entry !== folder) }
      return firstKey === undefined ? data : takeOut(data, folder, firstKey)
    })
  }

  function takeOut(data: AccountData, folder: CustomFolder, key: MediaKey): AccountData {
    return hasKey(folder.items, key) ? changeFolder(data, folder.id, ({ items }) => ({ items: without(items, key) })) : data
  }

  function renameFolder(id: string, input: string): { ok: true } | NameProblem {
    let result: { ok: true } | NameProblem = { ok: false, reason: 'gone' }
    changeActiveData((data) => {
      const checked = checkName(data.folders, input, id)
      result = checked.ok ? { ok: true } : checked
      return checked.ok ? changeFolder(data, id, () => ({ name: checked.name })) : data
    })
    return result
  }

  function deleteFolder(id: string): () => void {
    const accountId = activeAccount.value?.id
    if (!accountId) return () => {}
    let index = -1
    let removed: CustomFolder | undefined
    changeAccountData(accountId, (data) => {
      index = data.folders.findIndex((folder) => folder.id === id)
      removed = data.folders[index]
      return removed ? { ...data, folders: data.folders.filter((folder) => folder.id !== id) } : data
    })
    return () => changeAccountData(accountId, (data) =>
      !removed || data.folders.some((folder) => folder.id === id)
        ? data
        : { ...data, folders: insertAt(data.folders, index, removed) })
  }

  function toggleInFolder(folderId: string, media: SavedMedia): { isIn: boolean; undo: () => void } {
    const accountId = activeAccount.value?.id
    let result = { isIn: false, undo: () => {} }
    if (!accountId) return result
    const inFolder = (change: (data: AccountData, folder: CustomFolder) => AccountData) => changeAccountData(accountId, (data) => {
      const folder = data.folders.find((entry) => entry.id === folderId)
      return folder ? change(data, folder) : data
    })
    const putAt = (index: number, item: SavedMedia) => inFolder((data, folder) =>
      hasKey(folder.items, item.key) ? data : changeFolder(data, folderId, ({ items }) => ({ items: insertAt(items, index, item) })))

    inFolder((data, folder) => {
      const index = folder.items.findIndex((item) => item.key === media.key)
      if (index >= 0) {
        const removed = folder.items[index]
        result = { isIn: false, undo: () => putAt(index, removed) }
        return takeOut(data, folder, media.key)
      }
      result = { isIn: true, undo: () => inFolder((current, same) => takeOut(current, same, media.key)) }
      return changeFolder(data, folderId, ({ items }) => ({ items: [media, ...items] }))
    })
    return result
  }

  function setCategoryHidden(kind: SectionKind, categoryId: string, hidden: boolean): { undo: () => void } {
    const accountId = activeAccount.value?.id
    let undo = () => {}
    if (!accountId) return { undo }
    /** Leaves the list alone when the folder is already as wanted. */
    const set = (wanted: boolean, at = Infinity) => changeAccountData(accountId, (data) => {
      const ids = data.hiddenCategories[kind]
      const index = ids.indexOf(categoryId)
      if (index >= 0 === wanted) return data
      undo = () => set(!wanted, index < 0 ? undefined : index)
      const changed = wanted ? insertAt(ids, at, categoryId) : ids.filter((id) => id !== categoryId)
      return { ...data, hiddenCategories: { ...data.hiddenCategories, [kind]: changed } }
    })
    set(hidden)
    return { undo }
  }

  return {
    favorites, folders, hiddenCategories,
    isFavorite, toggleFavorite,
    createFolder, renameFolder, deleteFolder, toggleInFolder, isInFolder,
    setCategoryHidden,
    exportData: exportActiveData,
    importData: importActiveData,
  }
})
