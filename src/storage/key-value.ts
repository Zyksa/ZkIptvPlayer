import type { ProblemReporter } from './problems'

export type KeyValueDriver = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/**
 * localStorage or sessionStorage that never throws. A refused write stays in
 * memory, so the current session keeps working on a full or blocked storage.
 */
export interface KeyValueArea {
  read(key: string): string | null
  /** false when the value only lives in memory. */
  write(key: string, value: string): boolean
  remove(key: string): void
  /** What a reload would find, ignoring memory. */
  readPersisted(key: string): string | null
}

/** `open` runs on each access: merely reading `window.localStorage` throws when the browser blocks it. */
export function createKeyValueArea(open: () => KeyValueDriver, problems: ProblemReporter): KeyValueArea {
  const memory = new Map<string, string | null>()

  function readPersisted(key: string): string | null {
    try {
      return open().getItem(key)
    } catch {
      return null
    }
  }

  return {
    readPersisted,
    read(key) {
      return memory.has(key) ? memory.get(key) ?? null : readPersisted(key)
    },
    write(key, value) {
      try {
        const driver = open()
        driver.setItem(key, value)
        // Old data is deleted on the strength of this answer: believe the storage, not the call.
        if (driver.getItem(key) !== value) throw new Error('write was not kept')
        memory.delete(key)
        return true
      } catch (error) {
        memory.set(key, value)
        problems.report('data', error)
        return false
      }
    },
    remove(key) {
      try {
        open().removeItem(key)
        memory.delete(key)
      } catch {
        memory.set(key, null)
      }
    },
  }
}
