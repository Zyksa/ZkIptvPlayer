import { computed, onScopeDispose, readonly, ref, shallowRef, watch } from 'vue'
import { AppError, type CatalogItem, type SearchResult, type SectionKind, type SortOption } from '@/contracts'
import { groupsByRelevance, type ResultGroup } from '@/domain/search'
import { useCatalogStore } from '@/stores/catalog'
import { useLibraryStore } from '@/stores/library'

export interface SearchScope { kind: SectionKind; categoryId: string }

export interface ShownResults {
  result: SearchResult
  scope: SearchScope | null
  /** What to show first. Another order of the titles does not change it. */
  groups: ResultGroup[]
  /** Titles found outside the folder. Only counted when the folder has none. */
  elsewhere: number
  /** Where each row of the page was scrolled to, kept while other screens are open. */
  offsets: Map<string, number>
}

interface Kept { key: string; sources: readonly unknown[]; limit: number; shown: ShownResults }

/** Enough for the first screens. The rest comes when the end of the list is near. */
const FIRST_LIMIT = 200
const GROWTH = 5
/** Below this, saying that a search is running would only flicker. */
const SLOW_MS = 250

/** Last answer: coming back from a film shows the same list at once, at the same place. */
let kept: Kept | null = null

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const totalOf = ({ counts }: SearchResult) => counts.live + counts.movie + counts.series

/** Searches while the user types. Only the answer to the last question is shown. */
export function useCatalogSearch(
  text: () => string,
  scope: () => SearchScope | null,
  /** Undefined: the closest titles first. */
  sort: () => SortOption | undefined = () => undefined,
) {
  const catalog = useCatalogStore()
  const library = useLibraryStore()

  const keyOf = () => JSON.stringify([text(), scope(), sort()])
  /** An answer is no longer valid when one of these changes. */
  const sources = computed(() => [
    catalog.sections.live.data, catalog.sections.movie.data, catalog.sections.series.data, JSON.stringify(library.hiddenCategories),
  ])
  const isSame = (a: readonly unknown[], b: readonly unknown[]) => a.every((source, i) => source === b[i])

  const shown = shallowRef<ShownResults | null>(null)
  const error = shallowRef<AppError | null>(null)
  const isSlow = ref(false)
  let limit = FIRST_LIMIT
  let ticket = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  /** The first titles in another order can be anywhere among the matches: all of them are needed. */
  const longest = () => Math.max(1, ...KINDS.map((kind) => catalog.sections[kind].data?.items.length ?? 0))

  /** The order of the catalog itself, which already knows how to sort 200,000 titles. */
  function inOrder({ items }: SearchResult, order: SortOption, folder: SearchScope | null): SearchResult['items'] {
    const sorted = (kind: SectionKind): CatalogItem[] => {
      if (items[kind].length === 0) return []
      const found = new Set(items[kind].map(({ id }) => id))
      return catalog.list(kind, folder?.categoryId ?? null, order).filter(({ id }) => found.has(id))
    }
    return { live: sorted('live'), movie: sorted('movie'), series: sorted('series') }
  }

  async function run() {
    const mine = ++ticket
    clearTimeout(timer)
    isSlow.value = false
    const [asked, folder, order, key, from] = [text(), scope(), sort(), keyOf(), sources.value]
    if (!asked) {
      shown.value = null
      error.value = null
      return
    }
    timer = setTimeout(() => { isSlow.value = true }, SLOW_MS)
    try {
      const result = await catalog.search({ text: asked, limitPerKind: order ? longest() : limit, ...folder })
      const elsewhere = folder && totalOf(result) === 0 ? totalOf(await catalog.search({ text: asked, limitPerKind: 0 })) : 0
      if (mine !== ticket) return
      const offsets = kept?.key === key ? kept.shown.offsets : new Map<string, number>()
      const groups = groupsByRelevance(result)
      shown.value = { result: order ? { ...result, items: inOrder(result, order, folder) } : result, scope: folder, groups, elsewhere, offsets }
      error.value = null
      kept = { key, sources: from, limit, shown: shown.value }
    } catch (cause) {
      if (mine !== ticket) return
      // The account was closed or changed: its catalog starts another search when it arrives.
      if (cause instanceof AppError && cause.code === 'cancelled') return
      error.value = cause instanceof AppError ? cause : new AppError('unknown')
    } finally {
      if (mine === ticket) {
        clearTimeout(timer)
        isSlow.value = false
      }
    }
  }

  if (kept && kept.key === keyOf() && isSame(kept.sources, sources.value)) {
    shown.value = kept.shown
    limit = kept.limit
  } else void run()

  watch(keyOf, () => {
    limit = FIRST_LIMIT
    void run()
  })
  watch(sources, (next, previous) => { if (!isSame(next, previous)) void run() })
  onScopeDispose(() => {
    ticket++
    clearTimeout(timer)
  })

  /** Only asked for by a list that shows the current answer: a search under way replaces it anyway. */
  function loadMore() {
    if (!shown.value || shown.value.result.text !== text()) return
    limit *= GROWTH
    void run()
  }

  return { shown, error: readonly(error), isSlow: readonly(isSlow), loadMore, retry: run }
}
