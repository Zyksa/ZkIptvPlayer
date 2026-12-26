import type { Account, AccountData } from '@/contracts'
import { asText, cleanData, emptyData, isEmptyData, isFields, mergeData, parseJson } from './account-data'
import { providerOf } from './accounts'
import type { LegacyGroup } from './v1-reader'

export function readGroups(text: string | null): LegacyGroup[] {
  const file = parseJson(text)
  if (!isFields(file) || !Array.isArray(file.groups)) return []
  return file.groups.filter(isFields).map((group) => ({
    host: asText(group.host),
    username: asText(group.username),
    native: group.native === 'm3u' ? 'm3u' : 'xtream',
    xtream: cleanData(group.xtream),
    m3u: cleanData(group.m3u),
  }))
}

export function writeGroups(groups: LegacyGroup[]): string {
  return JSON.stringify({ schema: 2, groups })
}

export function mergeGroups(base: LegacyGroup[], added: LegacyGroup[]): LegacyGroup[] {
  const groups = [...base]
  for (const group of added) {
    const index = groups.findIndex((known) =>
      known.native === group.native && known.host === group.host && known.username === group.username)
    const known = groups[index]
    if (!known) groups.push(group)
    else groups[index] = { ...known, xtream: mergeData(known.xtream, group.xtream), m3u: mergeData(known.m3u, group.m3u) }
  }
  return groups
}

export function isFromProvider(account: Account, group: LegacyGroup): boolean {
  const provider = providerOf(account)
  return provider !== null && provider.host === group.host && provider.username === group.username
}

export function belongsTo(account: Account, group: LegacyGroup): boolean {
  if (!group.host) return account.kind === group.native
  if (isFromProvider(account, group)) return true
  // The streams of a playlist are often on another host than the playlist, and its
  // address does not always name the user.
  const username = providerOf(account)?.username
  return account.kind === 'm3u' && group.native === 'm3u' && (username === undefined || username === group.username)
}

/** Splits the groups between what `account` receives and what keeps waiting. */
export function claimGroups(account: Account, groups: LegacyGroup[]): { data: AccountData; rest: LegacyGroup[] } | null {
  let data = emptyData()
  const rest: LegacyGroup[] = []
  for (const group of groups) {
    if (!belongsTo(account, group)) {
      rest.push(group)
      continue
    }
    data = mergeData(data, group[account.kind])
    // An account of the other kind only gets a translated copy, sometimes a partial one:
    // the original waits for an account of its own kind.
    if (account.kind !== group.native) rest.push({ ...group, [account.kind]: emptyData() })
  }
  return isEmptyData(data) ? null : { data, rest }
}
