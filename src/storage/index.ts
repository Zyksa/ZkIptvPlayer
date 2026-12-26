import type { AppStorage, CatalogCache } from '@/contracts'
import { createAppStorage } from './app-storage'
import { createCatalogCache, type CatalogDriver } from './catalog-cache'
import { createIndexedDbDriver, deleteLegacyCatalogs } from './indexed-db'
import { createKeyValueArea, type KeyValueDriver } from './key-value'
import { createProblemReporter, type StorageProblemHandler } from './problems'

export { MAX_FAVORITES, MAX_FOLDER_NAME, MAX_HISTORY, cleanFolderName, emptyData, historyKey } from './account-data'
export type { StorageProblem, StorageProblemHandler } from './problems'

export interface StorageDrivers {
  local: () => KeyValueDriver
  session: () => KeyValueDriver
  catalogs: CatalogDriver
  deleteLegacyCatalogs: () => Promise<void>
  now?: () => number
  createId?: () => string
}

export interface LocalStorage {
  storage: AppStorage
  catalogs: CatalogCache
  /** Called when a write was refused. A problem met before the first subscription is delivered then. */
  onStorageProblem(handler: StorageProblemHandler): () => void
}

function randomId(): string {
  // `randomUUID` only exists on secure origins.
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
}

/** Opens the storage and takes over the data of version 1. Never throws. */
export function openStorage(drivers: StorageDrivers): LocalStorage {
  const problems = createProblemReporter()
  const catalogs = createCatalogCache(drivers.catalogs, (id) => storage.mayKeepCatalog(id), problems)
  const storage = createAppStorage({
    local: createKeyValueArea(drivers.local, problems),
    session: createKeyValueArea(drivers.session, problems),
    catalogs,
    now: drivers.now ?? Date.now,
    createId: drivers.createId ?? randomId,
  })
  try {
    if (storage.migrate()) {
      problems.forgetMissed()
      drivers.deleteLegacyCatalogs().catch(() => undefined)
    }
  } catch (error) {
    // The old keys are still there for a later version. The message could quote an address: only its type is logged.
    console.error('[storage] version 1 data not converted:', error instanceof Error ? error.name : 'unknown')
  }
  void catalogs.prune()
  return { storage, catalogs, onStorageProblem: problems.subscribe }
}

let shared: LocalStorage | null = null

/** The storage of this browser, opened on first use. */
export function getStorage(): LocalStorage {
  shared ??= openStorage({
    local: () => window.localStorage,
    session: () => window.sessionStorage,
    catalogs: createIndexedDbDriver(() => window.indexedDB),
    deleteLegacyCatalogs: () => deleteLegacyCatalogs(() => window.indexedDB),
  })
  return shared
}
