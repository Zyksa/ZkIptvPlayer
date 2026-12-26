import type { Account, AccountDraft } from '@/contracts'
import { getStorage } from '@/storage'
import { useSessionStore } from '@/stores/session'

function draftOf(account: Account): AccountDraft | null {
  if (account.kind === 'm3u') return account.url ? { kind: 'm3u', label: account.label, url: account.url } : null
  const { label, server, username, password } = account
  return password ? { kind: 'xtream', label, server, username, password } : null
}

/**
 * Changes "Rester connecté" for the open account. Does not go through a new sign-in: taking a password
 * back from the disk must work even when the provider does not answer.
 * Returns false when nothing could be saved.
 */
export function rememberAccount(account: Account, remember: boolean): boolean {
  const draft = draftOf(account)
  if (!draft) return false
  const { storage } = getStorage()
  storage.saveAccount(draft, { remember })
  const accounts = storage.listAccounts()
  const saved = accounts.find(({ id }) => id === account.id)
  if (saved?.remember !== remember) return false
  const session = useSessionStore()
  session.account = saved
  session.accounts = accounts
  return true
}
