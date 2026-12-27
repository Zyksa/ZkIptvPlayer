import { shallowRef, triggerRef } from 'vue'
import type { SectionKind } from '@/contracts'
import { createTabMemory } from '@/composables/tab-memory'
import { activeAccount } from '@/stores/account-data'
import { useCatalogStore } from '@/stores/catalog'

const memory = shallowRef(createTabMemory<string>('folders', 60))
const keyOf = (kind: SectionKind) => `${activeAccount.value?.id ?? ''}|${kind}`

/** Folder that was open the last time in this section, unless the provider removed it since. */
export function lastFolder(kind: SectionKind): string | undefined {
  const id = memory.value.get(keyOf(kind))
  const { data } = useCatalogStore().sections[kind]
  return id !== undefined && (!data || data.categories.some((category) => category.id === id)) ? id : undefined
}

export function rememberFolder(kind: SectionKind, id: string | undefined): void {
  memory.value.set(keyOf(kind), id)
  triggerRef(memory)
}
