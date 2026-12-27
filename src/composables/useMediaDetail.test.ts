// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, type EffectScope } from 'vue'
import { AppError, type CatalogItem, type SeriesDetail } from '@/contracts'
import { reportServer } from '@/platform/server-return'
import { useMediaDetail } from './useMediaDetail'

interface Request { id: string; signal: AbortSignal; resolve(detail: SeriesDetail): void; reject(error: AppError): void }
const requests: Request[] = []
const items = ['a', 'b'].map((id): CatalogItem => ({ kind: 'series', id, title: `Série ${id}`, categoryId: '1' }))
const catalog = reactive({
  account: { id: 'account', kind: 'xtream' } as { id: string; kind: string } | null,
  sections: { series: { status: 'ready', data: { items } as object | null, error: null as AppError | null } },
  itemById: (_kind: string, id: string) => (catalog.sections.series.data ? items.find((item) => item.id === id) : undefined),
  seriesDetail: (id: string, signal: AbortSignal) => new Promise((resolve, reject) => { requests.push({ id, signal, resolve, reject }) }),
  refresh: vi.fn(async () => undefined),
})
vi.mock('@/stores/catalog', () => ({ useCatalogStore: () => catalog }))
vi.mock('@/stores/history', () => ({ useHistoryStore: () => ({ entries: [] }) }))
vi.mock('@/stores/library', () => ({
  useLibraryStore: () => ({ favorites: [{ key: 'series:gone', kind: 'series', id: 'gone', title: 'Disparue' }], folders: [] }),
}))

const answer = (plot: string): SeriesDetail => ({ plot, seasons: [] })
const settle = async () => { await nextTick(); await Promise.resolve(); await nextTick() }
let scope: EffectScope

function open(id: string) {
  const wanted = ref(id)
  scope = effectScope()
  return { wanted, page: scope.run(() => useMediaDetail('series', () => wanted.value))! }
}
beforeEach(() => {
  requests.length = 0
  catalog.sections.series.status = 'ready'
  catalog.sections.series.data = { items }
})

it('never shows a late answer under another title', async () => {
  const { wanted, page } = open('a')
  wanted.value = 'b'
  await nextTick()
  expect(requests.map(({ id, signal }) => [id, signal.aborted])).toEqual([['a', true], ['b', false]])
  requests[1].resolve(answer('résumé de b'))
  await settle()
  requests[0].resolve(answer('résumé de a'))
  await settle()
  expect(page.detail.value?.plot).toBe('résumé de b')
  expect(page.media.value?.title).toBe('Série b')
  scope.stop()
})

it('gives the request up when the page is left', () => {
  open('a')
  scope.stop()
  expect(requests[0].signal.aborted).toBe(true)
})

it('keeps the error on screen until the new attempt succeeds', async () => {
  const { page } = open('a')
  requests[0].reject(new AppError('timeout'))
  await settle()
  expect(page.error.value?.code).toBe('timeout')
  page.retry()
  expect([page.error.value?.code, page.isRetrying.value, page.isLoading.value]).toEqual(['timeout', true, false])
  requests[1].resolve(answer('enfin'))
  await settle()
  expect([page.error.value, page.isRetrying.value, page.detail.value?.plot]).toEqual([null, false, 'enfin'])
  scope.stop()
})

it('asks nothing for what the provider removed, and keeps its title', () => {
  const { page } = open('gone')
  expect(requests).toEqual([])
  expect([page.isMissing.value, page.isLoading.value, page.media.value?.title]).toEqual([true, false, 'Disparue'])
  scope.stop()
})

it('does not call missing what is not loaded yet', () => {
  catalog.sections.series.data = null
  catalog.sections.series.status = 'loading'
  const { page } = open('gone')
  expect(page.isMissing.value).toBe(false)
  expect(requests).toHaveLength(1)
  scope.stop()
})

it('asks once when the catalog arrives after the page', async () => {
  catalog.sections.series.data = null
  const { page } = open('a')
  catalog.sections.series.data = { items }
  await settle()
  expect(requests).toHaveLength(1)
  requests[0].resolve(answer('résumé'))
  await settle()
  expect(page.detail.value?.plot).toBe('résumé')
  scope.stop()
})

it('reads the content again after an update, with the previous one still on screen', async () => {
  const { page } = open('a')
  requests[0].resolve(answer('ancien'))
  await settle()
  catalog.sections.series.data = { items }
  await settle()
  expect(requests).toHaveLength(2)
  expect([page.detail.value?.plot, page.isLoading.value]).toEqual(['ancien', false])
  requests[1].resolve(answer('nouveau'))
  await settle()
  expect(page.detail.value?.plot).toBe('nouveau')

  // Nobody asked for this one: its failure changes nothing on screen.
  catalog.sections.series.data = { items }
  await settle()
  requests[2].reject(new AppError('timeout'))
  await settle()
  expect([page.detail.value?.plot, page.error.value]).toEqual(['nouveau', null])
  scope.stop()
})

it('loads by itself when ZkPlayer is started again', async () => {
  const { page } = open('a')
  requests[0].reject(new AppError('server_stopped'))
  reportServer(false)
  await settle()
  expect(page.error.value?.code).toBe('server_stopped')
  reportServer(true)
  await settle()
  requests[1].resolve(answer('enfin'))
  await settle()
  expect([page.error.value, page.detail.value?.plot]).toEqual([null, 'enfin'])

  reportServer(false)
  reportServer(true)
  await settle()
  expect(requests).toHaveLength(2)
  scope.stop()
})
