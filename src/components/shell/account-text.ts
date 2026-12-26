import type { Account, AccountStatus } from '@/contracts'

const SOON_MS = 30 * 86_400_000
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

/** A playlist has a name; an Xtream account is known by its login. */
export const accountName = (account: Account): string => (account.kind === 'xtream' ? account.username : account.label)

/** Where the account comes from: tells two accounts with the same login apart. */
export function accountOrigin(account: Account): string {
  const address = account.kind === 'xtream' ? account.server : account.origin
  return address.replace(/^https?:\/\//, '')
}

export function accountInitials(name: string): string {
  const [first = '?', second] = name.match(/[\p{L}\p{N}]+/gu) ?? []
  return (second ? first.slice(0, 1) + second.slice(0, 1) : first.slice(0, 2)).toLocaleUpperCase('fr')
}

/** "Abonnement actif", or its end when it is near. */
export function describeSubscription(account: Account, status: AccountStatus | null): string {
  if (account.kind === 'm3u') return 'Playlist'
  if (!status || status.status === 'unknown') return 'Abonnement IPTV'
  if (status.status === 'expired') return 'Abonnement expiré'
  if (status.status === 'disabled') return 'Compte désactivé'
  const endsAt = status.expiresAt === null ? null : status.expiresAt * 1_000
  return endsAt !== null && endsAt - Date.now() < SOON_MS ? `Expire le ${dateFormat.format(endsAt)}` : 'Abonnement actif'
}
