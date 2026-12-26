export type Limiter = <T>(task: () => Promise<T>) => Promise<T>

/** Runs at most `max` tasks at a time. `newestFirst` suits a list being scrolled: what was asked last is on screen. */
export function createLimiter(max: number, { newestFirst = false } = {}): Limiter {
  const waiting: (() => void)[] = []
  let running = 0

  return async (task) => {
    // The slot is handed over by the task that ends, so nobody can take it in between.
    if (running >= max) await new Promise<void>((resolve) => { waiting.push(resolve) })
    else running++
    try {
      return await task()
    } finally {
      const next = newestFirst ? waiting.pop() : waiting.shift()
      if (next) next()
      else running--
    }
  }
}
