import type { CatalogDriver } from '@/storage/catalog-cache'
import { createCatalogEngine } from './catalog-engine'

/** Stands for the browser's Worker: same copies, same order, answers never synchronous. */
export function fakeWorkerClass(driver: CatalogDriver) {
  return class FakeWorker {
    static running = 0
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: (() => void) | null = null
    onmessageerror: (() => void) | null = null
    private isRunning = true
    private readonly handle = createCatalogEngine((answer) => this.later(() => this.onmessage?.({ data: structuredClone(answer) })), driver)

    constructor() {
      FakeWorker.running++
    }
    postMessage(message: Parameters<typeof this.handle>[0], transfer: Transferable[] = []) {
      const copy = structuredClone(message, { transfer })
      this.later(() => void this.handle(copy))
    }
    terminate() {
      if (this.isRunning) FakeWorker.running--
      this.isRunning = false
    }
    private later(run: () => void) {
      setImmediate(() => { if (this.isRunning) run() })
    }
  }
}
