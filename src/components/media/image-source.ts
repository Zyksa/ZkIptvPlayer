import { computed } from 'vue'
import { accountSecrets, safeImageUrl } from '@/domain/images'
import { activeAccount } from '@/stores/account-data'

const RETRY_AFTER_MS = 2 * 60_000
const MAX_FAILURES = 2_000

/** Dead addresses, by time of failure: scrolling back must not keep a slow provider busy with them. */
const failures = new Map<string, number>()

export function hasFailedRecently(address: string): boolean {
  const failedAt = failures.get(address)
  return failedAt !== undefined && Date.now() - failedAt < RETRY_AFTER_MS
}

export function rememberFailure(address: string): void {
  failures.delete(address)
  failures.set(address, Date.now())
  if (failures.size > MAX_FAILURES) failures.delete(failures.keys().next().value!)
}

// Computed once for all the pictures.
const access = computed(() => {
  const account = activeAccount.value
  if (!account) return {}
  return { allowedHost: account.kind === 'xtream' ? account.server : account.url, secrets: accountSecrets(account) }
})

/** `width` in CSS pixels. Null for an address that must not be loaded. */
export function imageAddress(url: string | undefined, width: number): string | null {
  return safeImageUrl(url, { ...access.value, width: Math.ceil(width * (window.devicePixelRatio || 1)) })
}
