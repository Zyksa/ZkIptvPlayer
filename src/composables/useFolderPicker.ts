import { readonly, ref, shallowRef } from 'vue'
import type { SavedMedia } from '@/contracts'

const media = shallowRef<SavedMedia | null>(null)
const isOpen = ref(false)

/** Opens the only "Ajouter à un dossier" dialog of the application, which GlobalDialogs shows. */
export function useFolderPicker() {
  return {
    open(next: SavedMedia) {
      media.value = next
      isOpen.value = true
    },
    close() {
      isOpen.value = false
    },
    isOpen: readonly(isOpen),
    /** Stays set while the dialog fades out. */
    media: readonly(media),
  }
}
