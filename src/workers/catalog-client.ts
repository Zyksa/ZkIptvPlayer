import {
  AppError,
  type CatalogEpisode, type CatalogItem, type CatalogSection, type MediaKey, type SearchQuery, type SearchResult, type SectionKind,
} from '@/contracts'
import type { CatalogAnswer, CatalogRequest, CatalogResult, Numbered, SectionOutcome } from './protocol'

export type SectionHandler = (section: CatalogSection) => void

/** One Worker, for the catalog of one account. Byte buffers are transferred: the caller loses them. */
export interface CatalogWorker {
  /**
   * `onSection` comes first; the promise resolves once the section can be searched too. Without `onSection`
   * and with `empty` when the list is empty and `refuseEmpty` is set.
   */
  parseSection(
    kind: SectionKind,
    bytes: { categories: ArrayBuffer | null; streams: ArrayBuffer },
    options: { secrets: string[]; refuseEmpty: boolean },
    onSection: SectionHandler,
  ): Promise<SectionOutcome>
  parsePlaylist(bytes: ArrayBuffer, secrets: string[]): Promise<Record<SectionKind, CatalogSection>>
  /** Resolves once all the sections found went through `onSection`. */
  readCache(accountId: string, onSection: SectionHandler): Promise<void>
  /** Writes sections the Worker already has. False when the storage refused. */
  writeCache(accountId: string, kinds: SectionKind[]): Promise<boolean>
  search(query: SearchQuery, options: { favorites: MediaKey[]; hidden: Record<SectionKind, string[]> }): Promise<SearchResult>
  /** Stops the Worker at once. What was asked is rejected with `cancelled`, so no late answer can arrive. */
  dispose(): void
}

interface Pending {
  resolve(result: CatalogResult): void
  reject(error: AppError): void
  onSection?: SectionHandler
  items: CatalogItem[]
  episodes: Record<string, CatalogEpisode[]>
}

export function createCatalogWorker(): CatalogWorker {
  const worker = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' })
  const pending = new Map<number, Pending>()
  let lastId = 0
  let stopped: AppError | null = null

  function stop(error: AppError) {
    if (stopped) return
    stopped = error
    worker.terminate()
    for (const { reject } of pending.values()) reject(error)
    pending.clear()
  }

  worker.onmessage = ({ data: answer }: MessageEvent<Numbered<CatalogAnswer>>) => {
    const request = pending.get(answer.id)
    if (!request) return
    switch (answer.type) {
      case 'items':
        for (const item of answer.items) request.items.push(item)
        break
      case 'episodes':
        Object.assign(request.episodes, Object.fromEntries(answer.episodes))
        break
      case 'section': {
        const { hasEpisodes, ...head } = answer.head
        const { items, episodes } = request
        request.items = []
        request.episodes = {}
        request.onSection?.({ ...head, items, ...(hasEpisodes ? { m3uEpisodes: episodes } : {}) })
        break
      }
      case 'done':
        pending.delete(answer.id)
        request.resolve(answer.result)
        break
      case 'failed':
        pending.delete(answer.id)
        request.reject(new AppError(answer.error.code, answer.error.detail))
        break
    }
  }
  // The script could not be loaded, or the memory ran out.
  worker.onerror = () => stop(new AppError('unknown', 'catalog worker stopped'))
  worker.onmessageerror = () => stop(new AppError('unknown', 'unreadable worker answer'))

  function ask(request: CatalogRequest, transfer: Transferable[] = [], onSection?: SectionHandler) {
    return new Promise<CatalogResult>((resolve, reject) => {
      if (stopped) return reject(stopped)
      const id = ++lastId
      pending.set(id, { resolve, reject, onSection, items: [], episodes: {} })
      worker.postMessage({ ...request, id } satisfies Numbered<CatalogRequest>, transfer)
    })
  }

  return {
    async parseSection(kind, { categories, streams }, options, onSection) {
      const transfer = categories ? [categories, streams] : [streams]
      return await ask({ type: 'parse_section', kind, categories, streams, ...options }, transfer, onSection) as SectionOutcome
    },
    async parsePlaylist(bytes, secrets) {
      const sections: Partial<Record<SectionKind, CatalogSection>> = {}
      await ask({ type: 'parse_playlist', bytes, secrets }, [bytes], (section) => { sections[section.kind] = section })
      return sections as Record<SectionKind, CatalogSection>
    },
    async readCache(accountId, onSection) {
      await ask({ type: 'read_cache', accountId }, [], onSection)
    },
    async writeCache(accountId, kinds) {
      return await ask({ type: 'write_cache', accountId, kinds }) === true
    },
    async search(query, options) {
      return await ask({ type: 'search', query, ...options }) as SearchResult
    },
    dispose: () => stop(new AppError('cancelled')),
  }
}
