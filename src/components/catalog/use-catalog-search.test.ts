import { effectScope, nextTick, reactive, ref, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, type CatalogItem, type SearchResult, type SortOption } from '@/contracts'
import { useCatalogSearch, type SearchScope } from './use-catalog-search'

interface Asked { text: string; limitPerKind: number; categoryId?: string; answer: (live?: number | SearchResult) => Promise<void>; fail: (error: Error) => Promise<void> }

const asked: Asked[] = []
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); await nextTick() }

const resultOf = (text: string, live: number): SearchResult => ({
  text, approximate: false, counts: { live, movie: 0, series: 0 }, items: { live: [], movie: [], series: [] }, categories: [],
})

const store = reactive({
  sections: { live: { data: null as unknown }, movie: { data: null as unknown }, series: { data: null as unknown } },
  list: () => ['1', '2', '3'].map((id) => ({ id }) as CatalogItem),
  search: ({ text, limitPerKind, categoryId }: { text: string; limitPerKind: number; categoryId?: string }) => new Promise<SearchResult>((resolve, reject) => {
    asked.push({
      text, limitPerKind, categoryId,
      answer: (live = 1) => { resolve(typeof live === 'number' ? resultOf(text, live) : live); return flush() },
      fail: (error) => { reject(error); return flush() },
    })
  }),
})
vi.mock('@/stores/catalog', () => ({ useCatalogStore: () => store }))
vi.mock('@/stores/library', () => ({ useLibraryStore: () => ({ hiddenCategories: {} }) }))

let scope: EffectScope
const text = ref('')
const folder = ref<SearchScope | null>(null)
const sort = ref<SortOption>()
const open = () => {
  scope = effectScope()
  return scope.run(() => useCatalogSearch(() => text.value, () => folder.value, () => sort.value))!
}

beforeEach(() => {
  vi.useFakeTimers()
  asked.length = 0
  text.value = ''
  folder.value = null
  sort.value = undefined
  store.sections.live.data = {}
  store.sections.movie.data = null
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

describe('useCatalogSearch', () => {
  it('only shows the answer to the last question', async () => {
    const { shown } = open()
    text.value = 'pha'
    await nextTick()
    text.value = 'phare'
    await nextTick()
    await asked[1].answer()
    await asked[0].answer()
    expect(shown.value?.result.text).toBe('phare')
  })

  it('keeps the previous results while a slow search runs, and says so', async () => {
    const { shown, isSlow } = open()
    text.value = 'forêt'
    await nextTick()
    await asked[0].answer()
    text.value = 'marée'
    await nextTick()
    expect(isSlow.value).toBe(false)
    vi.advanceTimersByTime(300)
    expect(isSlow.value).toBe(true)
    expect(shown.value?.result.text).toBe('forêt')
    await asked[1].answer()
    expect(isSlow.value).toBe(false)
    expect(shown.value?.result.text).toBe('marée')
  })

  it('clears at once, and ignores what was still running', async () => {
    const { shown } = open()
    text.value = 'orage'
    await nextTick()
    text.value = ''
    await nextTick()
    await asked[0].answer()
    expect(shown.value).toBeNull()
  })

  it('does not show a cancelled search as an error, but shows the others', async () => {
    const { error, retry } = open()
    text.value = 'hiver'
    await nextTick()
    await asked[0].fail(new AppError('cancelled'))
    expect(error.value).toBeNull()
    void retry()
    await asked[1].fail(new AppError('unknown'))
    expect(error.value?.code).toBe('unknown')
    void retry()
    await asked[2].answer()
    expect(error.value).toBeNull()
  })

  it('comes back to the same list without searching, unless the catalog changed', async () => {
    text.value = 'jardin'
    const before = open()
    await asked[0].answer()
    before.loadMore()
    await asked[1].answer()
    expect(asked[1].limitPerKind).toBeGreaterThan(asked[0].limitPerKind)
    const kept = before.shown.value
    scope.stop()

    expect(open().shown.value).toBe(kept)
    expect(asked).toHaveLength(2)
    scope.stop()

    store.sections.live.data = {}
    expect(open().shown.value).toBeNull()
    expect(asked).toHaveLength(3)
  })

  it('searches again when a section arrives', async () => {
    text.value = 'écho'
    open()
    await asked[0].answer()
    store.sections.movie.data = {}
    await nextTick()
    expect(asked).toHaveLength(2)
  })

  it('asks for every match to sort them, in the order of the catalog', async () => {
    store.sections.live.data = { items: Array.from({ length: 3_000 }) }
    text.value = 'phare'
    const { shown } = open()
    await asked[0].answer()
    sort.value = 'name_asc'
    await nextTick()
    expect(asked[1].limitPerKind).toBe(3_000)
    const found = resultOf('phare', 2)
    found.items.live = ['3', '1'].map((id) => ({ id, title: 'Phare' }) as CatalogItem)
    await asked[1].answer(found)
    expect(shown.value?.result.items.live.map(({ id }) => id)).toEqual(['1', '3'])
    expect(shown.value?.groups).toEqual(['live'])
  })

  it('counts what is outside the folder when it has nothing', async () => {
    text.value = 'phare'
    folder.value = { kind: 'live', categoryId: '2' }
    const { shown } = open()
    await asked[0].answer(0)
    expect(asked[1]).toMatchObject({ text: 'phare', categoryId: undefined })
    await asked[1].answer(12)
    expect(shown.value).toMatchObject({ elsewhere: 12, scope: { categoryId: '2' } })
  })
})
