import { AppError, type CatalogEpisode, type CatalogSection, type SectionKind } from '@/contracts'
import { parseM3u } from '@/domain/m3u'
import { buildSearchIndex, searchCatalog, type SearchIndex } from '@/domain/search'
import { buildSection } from '@/domain/section'
import { parseCategories, parseJson, parseLiveStreams, parseMovies, parseSeriesList } from '@/domain/xtream-schema'
import { createCatalogCache, type CatalogDriver } from '@/storage/catalog-cache'
import { createProblemReporter } from '@/storage/problems'
import type { CatalogAnswer, CatalogRequest, Numbered } from './protocol'

/**
 * Entries per message. The page rebuilds each message in one go: 200,000 entries at once would freeze it
 * for several hundred milliseconds.
 */
const CHUNK_SIZE = 5_000

const PARSERS = { live: parseLiveStreams, movie: parseMovies, series: parseSeriesList }

/** Everything the Worker does, apart from being one. Holds the sections of a single account. */
export function createCatalogEngine(post: (answer: Numbered<CatalogAnswer>) => void, driver: CatalogDriver) {
  const indexes: Partial<Record<SectionKind, SearchIndex>> = {}
  // The page decides what may be kept, see `saveSections` in the catalog store.
  const cache = createCatalogCache(driver, () => true, createProblemReporter())

  function publish(id: number, sections: CatalogSection[]) {
    for (const { items, m3uEpisodes, ...head } of sections) {
      for (let start = 0; start < items.length; start += CHUNK_SIZE) {
        post({ id, type: 'items', items: items.slice(start, start + CHUNK_SIZE) })
      }
      for (const episodes of chunksOfEpisodes(m3uEpisodes)) post({ id, type: 'episodes', episodes })
      post({ id, type: 'section', head: { ...head, hasEpisodes: m3uEpisodes !== undefined } })
    }
    // After all of them: showing the catalog comes first.
    for (const section of sections) indexes[section.kind] = buildSearchIndex(section)
  }

  async function run(id: number, request: CatalogRequest) {
    switch (request.type) {
      case 'parse_section': {
        const { kind, secrets } = request
        const items = PARSERS[kind](parseJson(decode(request.streams)), secrets)
        if (items.length === 0 && request.refuseEmpty) return false
        const received = readCategories(request.categories)
        const categories = received ?? indexes[kind]?.section.categories ?? []
        const foldersMissing = !received && categories.length === 0 && items.length > 0
        publish(id, [{ ...buildSection({ kind, items, categories }), ...(foldersMissing ? { foldersMissing } : {}) }])
        return true
      }
      case 'parse_playlist': {
        const { live, movie, series } = parseM3u(decode(request.bytes), { secrets: request.secrets })
        publish(id, [live, movie, series])
        return null
      }
      case 'read_cache':
        publish(id, Object.values(await cache.read(request.accountId) ?? {}))
        return null
      case 'write_cache': {
        const saved = await Promise.all(request.kinds.map((kind) => {
          const index = indexes[kind]
          return index ? cache.write(request.accountId, index.section) : false
        }))
        return saved.every(Boolean)
      }
      case 'search':
        return searchCatalog(indexes, request.query, { favorites: request.favorites, hidden: request.hidden })
    }
  }

  return async ({ id, ...request }: Numbered<CatalogRequest>) => {
    try {
      post({ id, type: 'done', result: await run(id, request) })
    } catch (error) {
      const { code, detail } = error instanceof AppError ? error : new AppError('unknown', error instanceof Error ? error.name : undefined)
      post({ id, type: 'failed', error: { code, detail } })
    }
  }
}

const decode = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes)

/** Null when unreadable: films without folders are better than no films. */
function readCategories(bytes: ArrayBuffer | null) {
  if (!bytes) return null
  try {
    return parseCategories(parseJson(decode(bytes)))
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_iptv') return null
    throw error
  }
}

function* chunksOfEpisodes(episodes: Record<string, CatalogEpisode[]> = {}): Generator<[string, CatalogEpisode[]][]> {
  let chunk: [string, CatalogEpisode[]][] = []
  let size = 0
  for (const entry of Object.entries(episodes)) {
    chunk.push(entry)
    size += entry[1].length
    if (size < CHUNK_SIZE) continue
    yield chunk
    chunk = []
    size = 0
  }
  if (chunk.length > 0) yield chunk
}
