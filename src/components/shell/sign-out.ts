import { ref } from 'vue'

const isOpen = ref(false)
const erase = ref(false)

/** Opens the only sign-out dialog. `eraseData` ticks "Effacer aussi…" beforehand. */
export function askSignOut({ eraseData = false } = {}): void {
  erase.value = eraseData
  isOpen.value = true
}

export const signOutDialog = { isOpen, erase }
