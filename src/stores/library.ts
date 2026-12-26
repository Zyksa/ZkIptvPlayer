import { computed } from 'vue'
import { defineStore } from 'pinia'
import type { AccountData, CustomFolder, MediaKey, SavedMedia, SectionKind } from '@/contracts'
import { hashText } from '@/domain/ids'
import { MAX_FAVORITES, cleanFolderName } from '@/storage'
import {
  activeAccount, activeData, changeAccountData, changeActiveData, exportActiveData, importActiveData,
} from './account-data'

type FavoriteResult = { ok: true; favorite: boolean; undo: () => void } | { ok: false; reason: 'full' }
type NameProblem = { ok: false; reason: 'empty' | 'duplicate' }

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
    let result: FavoriteResult = { ok: false, reason: 'full' }
    if (!accountId) return result
    changeAccountData(accountId, (data) => {
      const index = data.favorites.findIndex((item) => item.key === media.key)
      if (index >= 0) {
        const removed = data.favorites[index]
        result = { ok: true, favorite: false, undo: () => restoreFavorite(accountId, index, removed) }
        return { ...data, favorites: without(data.favorites, media.key) }
      }
      // Saving a longer list would silently drop the oldest one.
      if (data.favorites.length >= MAX_FAVORITES) return data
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

  function createFolder(input: string): { ok: true; id: string } | NameProblem {
    let result: { ok: true; id: string } | NameProblem = { ok: false, reason: 'empty' }
    changeActiveData((data) => {
      const checked = checkName(data.folders, input)
      if (!checked.ok) {
        result = checked
        return data
      }
      const now = Date.now()
      const id = `f${hashText(`${checked.name}|${now}`)}`
      result = { ok: true, id }
      return { ...data, folders: [...data.folders, { id, name: checked.name, items: [], createdAt: now, updatedAt: now }] }
    })
    return result
  }

  function renameFolder(id: string, input: string): { ok: true } | NameProblem {
    let result: { ok: true } | NameProblem = { ok: true }
    changeActiveData((data) => {
      const checked = checkName(data.folders, input, id)
      if (checked.ok) return changeFolder(data, id, () => ({ name: checked.name }))
      result = checked
      return data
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

  /** Returns whether the folder now holds this content. */
  function toggleInFolder(folderId: string, media: SavedMedia): boolean {
    let inFolder = false
    changeActiveData((data) => {
      const folder = data.folders.find((entry) => entry.id === folderId)
      if (!folder) return data
      inFolder = !hasKey(folder.items, media.key)
      return changeFolder(data, folderId, ({ items }) => ({
        items: inFolder ? [media, ...items] : without(items, media.key),
      }))
    })
    return inFolder
  }

  function setCategoryHidden(kind: SectionKind, categoryId: string, hidden: boolean) {
    changeActiveData((data) => {
      const others = data.hiddenCategories[kind].filter((id) => id !== categoryId)
      return {
        ...data,
        hiddenCategories: { ...data.hiddenCategories, [kind]: hidden ? [...others, categoryId] : others },
      }
    })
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
