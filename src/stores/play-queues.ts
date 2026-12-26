// What was handed to VLC, kept across reloads. The local server only knows keys: without this,
// a page opened again after three episodes could not name them, nor tell which one comes next.
import type { MediaKey, SavedMedia } from '@/contracts'
import { getStorage } from '@/storage'
import { cleanMedia, isFields, parseJson } from '@/storage/account-data'
import { secretsOf } from '@/storage/accounts'
import { createKeyValueArea } from '@/storage/key-value'
import { createProblemReporter } from '@/storage/problems'

const QUEUES = 'zkplayer.queues'
const SYNC_POINT = 'zkplayer.synced'
/** Two quick clicks replace the queue twice before the first video has reported its position. */
const MAX_QUEUES = 3

export interface PlayQueue {
  /** Account id. */
  scope: string
  items: SavedMedia[]
}
/** How far the positions of a VLC session were copied into the history. */
export interface SyncPoint {
  session: string
  /** `updatedAt` of the latest position copied. */
  at: number
  /** Last content noted as started. */
  started: MediaKey | null
}

// Not the user's data: a refused write is not worth the "storage full" banner.
const problems = createProblemReporter()
const local = createKeyValueArea(() => window.localStorage, problems)
const session = createKeyValueArea(() => window.sessionStorage, problems)
const AREAS = [session, local]

const findAccount = (id: string) => getStorage().storage.listAccounts().find((account) => account.id === id)

/** Titles watched in a sign-in that is not remembered leave with the tab. */
function areaOf(scope: string) {
  return findAccount(scope)?.remember ? local : session
}

const parsed = new Map<string, { text: string | null; queues: PlayQueue[] }>()

function readQueues(area: typeof local): PlayQueue[] {
  const name = area === local ? 'local' : 'session'
  const text = area.read(QUEUES)
  const known = parsed.get(name)
  if (known?.text === text) return known.queues
  const value = parseJson(text)
  const queues = (Array.isArray(value) ? value : []).flatMap((queue) => {
    if (!isFields(queue) || typeof queue.scope !== 'string' || !Array.isArray(queue.items)) return []
    const items = queue.items.map((item) => cleanMedia(item, [])).filter((item) => item !== null)
    return [{ scope: queue.scope, items }]
  })
  parsed.set(name, { text, queues })
  return queues
}

/** `items` starts with the content played, followed by what comes after it, queued in VLC or not. */
export function rememberQueue(scope: string, items: SavedMedia[]): void {
  const account = findAccount(scope)
  if (!account) return
  const secrets = secretsOf(account)
  const queue = { scope, items: items.map((item) => cleanMedia(item, secrets)).filter((item) => item !== null) }
  const area = areaOf(scope)
  // Retrying the same content must not push out the video VLC may still be playing.
  const others = readQueues(area).filter((other) => other.scope !== scope || other.items[0]?.key !== queue.items[0]?.key)
  area.write(QUEUES, JSON.stringify([queue, ...others].slice(0, MAX_QUEUES)))
}

/** `next` is null when nothing is known to follow. */
export function findQueued(scope: string, key: MediaKey): { media: SavedMedia; next: SavedMedia | null } | null {
  for (const queue of readQueues(areaOf(scope))) {
    if (queue.scope !== scope) continue
    const index = queue.items.findIndex((item) => item.key === key)
    if (index >= 0) return { media: queue.items[index], next: queue.items[index + 1] ?? null }
  }
  return null
}

/** Removes the titles left by accounts that no longer exist. */
export function forgetOrphanQueues(): void {
  for (const area of AREAS) {
    const queues = readQueues(area)
    const kept = queues.filter((queue) => findAccount(queue.scope))
    if (kept.length === queues.length) continue
    if (kept.length > 0) area.write(QUEUES, JSON.stringify(kept))
    else area.remove(QUEUES)
  }
}

export function readSyncPoint(scope: string, sessionId: string): SyncPoint {
  const value = parseJson(areaOf(scope).read(SYNC_POINT))
  if (!isFields(value) || value.session !== sessionId) return { session: sessionId, at: 0, started: null }
  return {
    session: sessionId,
    at: typeof value.at === 'number' ? value.at : 0,
    started: typeof value.started === 'string' ? value.started : null,
  }
}

export function writeSyncPoint(scope: string, point: SyncPoint): void {
  areaOf(scope).write(SYNC_POINT, JSON.stringify(point))
}
