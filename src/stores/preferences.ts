import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { Preferences, SectionKind, SortOption } from '@/contracts'
import { getStorage } from '@/storage'

/** Settings of this browser, shared by every account. */
export const usePreferencesStore = defineStore('preferences', () => {
  const values = ref<Preferences>(getStorage().storage.loadPreferences())

  function reload() {
    values.value = getStorage().storage.loadPreferences()
  }

  // Another tab may have written since: only what changes here is replaced.
  function change(apply: (stored: Preferences) => Preferences) {
    const { storage } = getStorage()
    storage.savePreferences(apply(storage.loadPreferences()))
    reload()
  }

  function update(patch: Partial<Omit<Preferences, 'schema' | 'sort'>>) {
    change((stored) => ({ ...stored, ...patch }))
  }

  function setSort(kind: SectionKind, sort: SortOption) {
    change((stored) => ({ ...stored, sort: { ...stored.sort, [kind]: sort } }))
  }

  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === 'zkplayer.prefs') reload()
  })

  return { values, update, setSort }
})
