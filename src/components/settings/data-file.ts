import { useLibraryStore } from '@/stores/library'
import { restorePosters } from '@/stores/restore-posters'

/** Same limit as the storage, checked before a wrong file fills the memory. */
const MAX_BYTES = 5 * 1024 * 1024

export function downloadData(): void {
  const url = URL.createObjectURL(new Blob([useLibraryStore().exportData()], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  const now = new Date()
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, '0')).join('-')
  link.download = `zkplayer-${day}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Returns false, and changes nothing, when the file is not an export of ZkPlayer. */
export async function importData(file: File): Promise<boolean> {
  if (file.size > MAX_BYTES) return false
  try {
    useLibraryStore().importData(await file.text())
  } catch {
    return false
  }
  restorePosters()
  return true
}
