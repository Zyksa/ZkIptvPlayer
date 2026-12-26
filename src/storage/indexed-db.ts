import type { CatalogDriver } from './catalog-cache'

const DATABASE = 'zkplayer'
const STORE = 'catalogs'
const LEGACY_DATABASE = 'zkplayer_catalog_cache'

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function createIndexedDbDriver(open: () => IDBFactory): CatalogDriver {
  let connection: Promise<IDBDatabase> | null = null

  function connect(): Promise<IDBDatabase> {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = open().open(DATABASE, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE)
      request.onsuccess = () => {
        const database = request.result
        const forget = () => { connection = null }
        // Another tab may need to upgrade or delete the database.
        database.onversionchange = () => { database.close(); forget() }
        database.onclose = forget
        resolve(database)
      }
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      connection = null
      throw error
    })
    return connection
  }

  async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const transaction = (await connect()).transaction(STORE, mode)
    const request = action(transaction.objectStore(STORE))
    // A full disk is only reported when the transaction ends.
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error ?? request.error)
    })
    return request.result
  }

  return {
    get: (key) => run('readonly', (store) => store.get(key)),
    async put(key, value) {
      await run('readwrite', (store) => store.put(value, key))
    },
    async delete(keys) {
      for (const key of keys) await run('readwrite', (store) => store.delete(key))
    },
    async keys() {
      const keys = await run('readonly', (store) => store.getAllKeys())
      return keys.filter((key) => typeof key === 'string')
    },
  }
}

/** Catalogs saved by version 1, whose stream URLs hold the password. */
export async function deleteLegacyCatalogs(open: () => IDBFactory): Promise<void> {
  await settled(open().deleteDatabase(LEGACY_DATABASE))
}
