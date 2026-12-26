import type { CatalogCache, CatalogSection, SectionKind } from '@/contracts'
import { isFields } from './account-data'
import type { ProblemReporter } from './problems'

const SECTIONS: readonly SectionKind[] = ['live', 'movie', 'series']

export interface CatalogDriver {
  get(key: string): Promise<unknown>
  put(key: string, value: unknown): Promise<void>
  delete(keys: string[]): Promise<void>
  keys(): Promise<string[]>
}

export interface ManagedCatalogCache extends CatalogCache {
  /** Drops the catalogs of accounts that no longer exist or must not leave a trace. */
  prune(): Promise<void>
}

function catalogKey(accountId: string, kind: SectionKind): string {
  return `${accountId}/${kind}`
}

/**
 * Only the frame is checked: the items were validated before being written, and
 * checking 200 000 of them again would freeze the page at startup.
 */
function isSection(value: unknown, kind: SectionKind): value is CatalogSection {
  return isFields(value)
    && value.kind === kind
    && Array.isArray(value.items)
    && Array.isArray(value.categories)
    && value.orderByName instanceof Uint32Array
    && value.orderByName.length === value.items.length
    && typeof value.fetchedAt === 'number'
    && (value.m3uEpisodes === undefined || isFields(value.m3uEpisodes))
}

/** `mayKeep` is asked when the write starts: signing out during a download must not leave a playlist behind. */
export function createCatalogCache(
  driver: CatalogDriver,
  mayKeep: (accountId: string) => boolean,
  problems: ProblemReporter,
): ManagedCatalogCache {
  // One operation at a time, so a read or a write never overtakes the deletion requested before it.
  let queue: Promise<unknown> = Promise.resolve()
  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = queue.then(run)
    queue = result.catch(() => undefined)
    return result
  }

  return {
    read(accountId) {
      return enqueue(async () => {
        const values = await Promise.all(SECTIONS.map((kind) => driver.get(catalogKey(accountId, kind))))
        const sections: Partial<Record<SectionKind, CatalogSection>> = {}
        SECTIONS.forEach((kind, index) => {
          const value = values[index]
          if (isSection(value, kind)) sections[kind] = value
        })
        return Object.keys(sections).length > 0 ? sections : null
      }).catch(() => null)
    },
    write(accountId, section) {
      return enqueue(async () => {
        if (!mayKeep(accountId)) return false
        await driver.put(catalogKey(accountId, section.kind), section)
        return true
      }).catch((error: unknown) => {
        problems.report('catalog', error)
        return false
      })
    },
    delete(accountId) {
      return enqueue(() => driver.delete(SECTIONS.map((kind) => catalogKey(accountId, kind)))).catch(() => undefined)
    },
    prune() {
      return enqueue(async () => {
        const orphans = (await driver.keys()).filter((key) => !mayKeep(key.slice(0, key.lastIndexOf('/'))))
        if (orphans.length > 0) await driver.delete(orphans)
      }).catch(() => undefined)
    },
  }
}
