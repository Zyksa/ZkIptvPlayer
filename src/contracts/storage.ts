import type { Account } from './account'
import type { CatalogSection, SectionKind } from './media'
import type { AccountData, Preferences } from './user-data'

export interface AppStorage {
  listAccounts(): Account[]
  getActiveAccount(): Account | null
  /** Retrouve un compte existant (même serveur et même utilisateur, ou même playlist) ou en crée un. */
  saveAccount(draft: AccountDraft, options: { remember: boolean }): Account
  /** Le compte que `saveAccount` retrouverait, même déconnecté. Lève AppError('invalid_url'). */
  findAccount(draft: AccountDraft): Account | null
  updateAccount(id: string, patch: Partial<AccountDraft>): Account
  setActiveAccount(id: string | null): void
  /** Retire mot de passe et URL de playlist, garde les données. */
  forgetSecrets(id: string): void
  /** Efface le compte, ses données et son catalogue. */
  deleteAccount(id: string): Promise<void>
  loadData(accountId: string): AccountData
  /** Écrit tout de suite. Ne lève jamais : renvoie false si le stockage est plein ou bloqué. */
  saveData(accountId: string, data: AccountData): boolean
  loadPreferences(): Preferences
  savePreferences(preferences: Preferences): boolean
  /** Fichier JSON sans aucun secret. */
  exportData(accountId: string): string
  /** Fusionne ; lève AppError('unknown') si le fichier n'est pas valide. */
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
