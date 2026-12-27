import type { Account } from './account'
import type { CatalogSection, SectionKind } from './media'
import type { AccountData, Preferences } from './user-data'

export interface AppStorage {
  listAccounts(): Account[]
  getActiveAccount(): Account | null
  /** Finds an existing account (same server and same user, or same playlist) or creates one. */
  saveAccount(draft: AccountDraft, options: { remember: boolean }): Account
  /** The account that `saveAccount` would find, even signed out. Throws AppError('invalid_url'). */
  findAccount(draft: AccountDraft): Account | null
  updateAccount(id: string, patch: Partial<AccountDraft>): Account
  setActiveAccount(id: string | null): void
  /** Removes the password and the playlist address, keeps the data. */
  forgetSecrets(id: string): void
  /** Erases the account, its data and its catalog. */
  deleteAccount(id: string): Promise<void>
  loadData(accountId: string): AccountData
  /** Writes at once. Never throws: returns false when the storage is full or blocked. */
  saveData(accountId: string, data: AccountData): boolean
  loadPreferences(): Preferences
  savePreferences(preferences: Preferences): boolean
  /** JSON file without any secret. */
  exportData(accountId: string): string
  /** Merges. Throws AppError('unknown') when the file is not valid. */
  importData(accountId: string, json: string): AccountData
}
export type AccountDraft =
  | { kind: 'xtream'; label?: string; server: string; username: string; password: string }
  | { kind: 'm3u'; label?: string; url: string }

export interface CatalogCache {
  read(accountId: string): Promise<Partial<Record<SectionKind, CatalogSection>> | null>
  write(accountId: string, section: CatalogSection): Promise<boolean>
  delete(accountId: string): Promise<void>
}
