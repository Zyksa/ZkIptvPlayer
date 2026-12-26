export interface StorageProblem {
  /** What could not be written: the user's own data, or a catalog that can be downloaded again. */
  target: 'data' | 'catalog'
  reason: 'full' | 'blocked'
}
export type StorageProblemHandler = (problem: StorageProblem) => void

export interface ProblemReporter {
  report(target: StorageProblem['target'], error: unknown): void
  subscribe(handler: StorageProblemHandler): () => void
  /** Drops a problem nobody has heard of yet, because a second attempt succeeded. */
  forgetMissed(): void
}

function reasonOf(error: unknown): StorageProblem['reason'] {
  const name = error instanceof Error || error instanceof DOMException ? error.name : ''
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'full' : 'blocked'
}

export function createProblemReporter(): ProblemReporter {
  const handlers = new Set<StorageProblemHandler>()
  // Startup writes happen before the interface can listen.
  let missed: StorageProblem | null = null

  function notify(handler: StorageProblemHandler, problem: StorageProblem) {
    try {
      handler(problem)
    } catch {
      // A failing banner must not turn a refused write into an exception.
    }
  }

  return {
    report(target, error) {
      const problem: StorageProblem = { target, reason: reasonOf(error) }
      if (handlers.size === 0) {
        if (missed?.target !== 'data') missed = problem
        return
      }
      for (const handler of handlers) notify(handler, problem)
    },
    subscribe(handler) {
      handlers.add(handler)
      if (missed) {
        const problem = missed
        missed = null
        notify(handler, problem)
      }
      return () => handlers.delete(handler)
    },
    forgetMissed() {
      missed = null
    },
  }
}
