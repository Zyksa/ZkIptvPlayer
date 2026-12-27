import { computed, shallowRef } from 'vue'
import { AppError } from '@/contracts'
import type { Account, AccountData } from '@/contracts'
import { emptyData, getStorage } from '@/storage'

const account = shallowRef<Account | null>(null)
const data = shallowRef<AccountData>(emptyData())

/** Account whose data is on screen. Shared by the library, history and playback stores. */
export const activeAccount = computed(() => account.value)
/** Replaced on every change, never modified in place. */
export const activeData = computed(() => data.value)

const SLOW_PARTS = ['favorites', 'folders', 'hiddenCategories'] as const

/** Playback saves every few seconds: lists it did not touch keep their identity, so nothing redraws them. */
function show(next: AccountData) {
  const shown: AccountData = { ...next }
  for (const part of SLOW_PARTS) {
    if (JSON.stringify(data.value[part]) === JSON.stringify(next[part])) Object.assign(shown, { [part]: data.value[part] })
  }
  data.value = shown
}

function reload() {
  if (account.value) show(getStorage().storage.loadData(account.value.id))
}

function onStorageEvent(event: StorageEvent) {
  // A null key means the whole storage was cleared.
  if (account.value && (event.key === null || event.key.endsWith(account.value.id))) reload()
}

/** Call it when an account becomes active, and again when its connection was edited. */
export function openAccountData(next: Account): void {
  account.value = next
  reload()
  // Another tab may change the same account. Adding the same listener twice has no effect.
  window.addEventListener('storage', onStorageEvent)
}

/** Call it on sign-out, before or after the account is deleted. */
export function closeAccountData(): void {
  window.removeEventListener('storage', onStorageEvent)
  account.value = null
  data.value = emptyData()
}

/**
 * The only way to change saved data. `change` receives what is stored right now, because another tab
 * may have written since; it returns a new object, or the same one to leave everything as it is.
 * Works for an account that is not active: VLC may still be playing one of its videos.
 * `change` is not called for an account that no longer exists: nothing could be kept.
 */
export function changeAccountData(accountId: string, change: (stored: AccountData) => AccountData): void {
  const { storage } = getStorage()
  if (storage.listAccounts().some(({ id }) => id === accountId)) {
    const stored = storage.loadData(accountId)
    const next = change(stored)
    // A refused write stays in the memory of the storage, which also tells the interface about it.
    if (next !== stored) storage.saveData(accountId, next)
  }
  if (account.value?.id === accountId) reload()
}

export function changeActiveData(change: (stored: AccountData) => AccountData): void {
  if (account.value) changeAccountData(account.value.id, change)
}

export function exportActiveData(): string {
  return getStorage().storage.exportData(requireAccount().id)
}

export function importActiveData(json: string): void {
  getStorage().storage.importData(requireAccount().id, json)
  reload()
}

function requireAccount(): Account {
  if (!account.value) throw new AppError('unknown', 'no active account')
  return account.value
}
