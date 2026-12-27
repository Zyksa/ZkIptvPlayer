const PREFIX = 'zkplayer:tab:'
const areas = new Set<{ clear(): void }>()

/**
 * Small values kept until the browser tab is closed, a reload included. Only for the comfort of the screens:
 * never a password nor an address of the provider. The oldest values go first beyond `max`.
 */
export function createTabMemory<T>(name: string, max: number) {
  const key = PREFIX + name
  const values = new Map<string, T>(read())

  function read(): [string, T][] {
    try {
      const saved: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? '[]')
      return Array.isArray(saved) ? saved.filter((entry) => Array.isArray(entry) && typeof entry[0] === 'string') : []
    } catch {
      return []
    }
  }

  function write() {
    try {
      if (values.size > 0) window.sessionStorage.setItem(key, JSON.stringify([...values]))
      else window.sessionStorage.removeItem(key)
    } catch {
      // Blocked or full: it still works until the next reload.
    }
  }

  const area = {
    get: (id: string) => values.get(id),
    /** undefined removes the value. */
    set(id: string, value: T | undefined) {
      values.delete(id)
      if (value !== undefined) values.set(id, value)
      if (values.size > max) values.delete(values.keys().next().value!)
      write()
    },
    clear() {
      values.clear()
      write()
    },
  }
  areas.add(area)
  return area
}

/** After a sign-out: what was searched and opened must not stay in the browser. */
export function forgetTabMemory(): void {
  for (const area of areas) area.clear()
}
