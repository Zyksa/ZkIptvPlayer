import type { CustomFolder, SearchResult } from '@/contracts'
import { foldText } from '@/domain/text'

/** Folder found by a search: one of the user's own, or one of the provider. */
export type FoundFolder = { folder: CustomFolder } | SearchResult['categories'][number]

export const folderKey = (found: FoundFolder) => ('folder' in found ? `mine:${found.folder.id}` : `${found.kind}:${found.category.id}`)

/** The user's own folders whose name has every word, in any order, in the order of "Ma liste". */
export function findOwnFolders(folders: readonly CustomFolder[], text: string): FoundFolder[] {
  const words = foldText(text).split(' ').filter(Boolean)
  if (words.length === 0) return []
  return folders.filter(({ name }) => {
    const folded = foldText(name)
    return words.every((word) => folded.includes(word))
  }).map((folder) => ({ folder }))
}
