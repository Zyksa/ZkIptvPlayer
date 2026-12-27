import { defineStore } from 'pinia'
import { computed, markRaw, shallowReactive, shallowRef, watch } from 'vue'
import {
  AppError,
  type Account, type CatalogEpisode, type CatalogItem, type CatalogSection, type CatalogSources, type MovieDetail,
  type SearchQuery, type SearchResult, type SectionKind, type SectionState, type SeriesDetail, type SortOption,
} from '@/contracts'
import { accountSecrets } from '@/domain/images'
import { isHidden } from '@/domain/search'
import { isInCategory } from '@/domain/section'
import { getPlatform } from '@/platform'
import { serverReturns } from '@/platform/server-return'
import { loadPlaylist, type LoadedPlaylist } from '@/provider/connect'
import { createLimiter, type Limiter } from '@/provider/limiter'
import { fetchMovieDetail, fetchSection, fetchSeriesDetail, isRefusal } from '@/provider/xtream'
import { getStorage } from '@/storage'
import { createCatalogWorker, type CatalogWorker } from '@/workers/catalog-client'

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const MAX_AGE_MS = 12 * 3_600_000
const AGE_CHECK_MS = 30 * 60_000
const MAX_DETAILS = 100
const MAX_LISTS = 50
const MAX_DOWNLOADS = 2

const NO_SOURCES: CatalogSources = {
  hiddenCategories: () => ({ live: [], movie: [], series: [] }),
  favoriteKeys: () => [],
  showEpg: () => true,
}
const sources = shallowRef(NO_SOURCES)

/** Tells the catalog where to read what belongs to other stores. To be called once, at startup. */
export function configureCatalog(next: CatalogSources): void {
  sources.value = next
}
/** For the TV guide, which follows the same settings. */
export const catalogSources = (): CatalogSources => sources.value

export interface OpenOptions {
  /** Sections already downloaded while connecting. */
  playlist?: LoadedPlaylist | null
  /** Called after each update: null when the provider answered, or the reason why nothing came. */
  onUpdated(error: AppError | null): void
}

/** The catalog on screen. Everything that arrives for another one is dropped. */
interface Opened {
  account: Account
  worker: CatalogWorker
  abort: AbortController
  /** Shared by all the downloads of the account. */
  limit: Limiter
  downloads: Partial<Record<SectionKind, Promise<void>>>
  details: Map<string, MovieDetail | SeriesDetail>
  /** Sections whose last update asked by the user brought an empty list, which was refused. */
  emptied: Set<SectionKind>
  timer: ReturnType<typeof setInterval>
  onUpdated: OpenOptions['onUpdated']
}

const emptySection = (): SectionState => ({ status: 'idle', refreshing: false, error: null, data: null })

export const useCatalogStore = defineStore('catalog', () => {
  // Shallow: making 200,000 entries reactive would freeze the page.
  const sections: Record<SectionKind, SectionState> = {
    live: shallowReactive(emptySection()),
    movie: shallowReactive(emptySection()),
    series: shallowReactive(emptySection()),
  }
  const account = shallowRef<Account | null>(null)
  let current: Opened | null = null

  // ---------------------------------------------------------------- opening

  /** Shows what is known of this account. Resolves to false when nothing is: `refreshStale` has to follow anyway. */
  async function open(next: Account, { playlist, onUpdated }: OpenOptions): Promise<boolean> {
    close()
    const opened: Opened = {
      account: next,
      worker: playlist?.worker ?? createCatalogWorker(),
      abort: new AbortController(),
      limit: createLimiter(MAX_DOWNLOADS),
      downloads: {},
      details: new Map(),
      emptied: new Set(),
      // The application can stay open for days.
      timer: setInterval(() => { void update(KINDS.filter(isOld)) }, AGE_CHECK_MS),
      onUpdated,
    }
    current = opened
    account.value = next
    if (playlist) {
      for (const kind of KINDS) publish(opened, playlist.sections[kind])
      void saveSections(opened, KINDS)
      return true
    }
    for (const kind of KINDS) sections[kind].status = 'loading'
    try {
      await opened.worker.readCache(next.id, (section) => publish(opened, section))
    } catch {
      // Closed meanwhile, or unreadable: the download replaces it.
    }
    return opened === current && KINDS.some((kind) => sections[kind].data !== null)
  }

  function close() {
    if (current) {
      clearInterval(current.timer)
      current.abort.abort()
      current.worker.dispose()
      current = null
    }
    account.value = null
    for (const kind of KINDS) Object.assign(sections[kind], emptySection())
  }

  function publish(opened: Opened, section: CatalogSection) {
    if (opened !== current) return
    const error = section.foldersMissing ? new AppError('http', 'no folders') : null
    Object.assign(sections[section.kind], { status: 'ready', refreshing: false, error, data: markRaw(section) })
  }

  /** Asked again after the write: the user may have signed out during it. */
  function mayKeep({ account: { id } }: Opened): boolean {
    const saved = getStorage().storage.listAccounts().find((known) => known.id === id)
    return saved !== undefined && saved.remember && (saved.kind === 'xtream' || saved.url !== undefined)
  }

  /** The Worker writes, because copying a large section would freeze the page. */
  async function saveSections(opened: Opened, kinds: readonly SectionKind[]) {
    if (!mayKeep(opened)) return
    const { catalogs } = getStorage()
    const saved = await opened.worker.writeCache(opened.account.id, [...kinds]).catch(() => null)
    if (!mayKeep(opened)) await catalogs.delete(opened.account.id)
    else if (saved === false && opened === current) {
      // This second attempt will most likely fail too, but it tells the user why.
      for (const kind of kinds) {
        const { data } = sections[kind]
        if (data && !(await catalogs.write(opened.account.id, data))) break
      }
    }
  }

  // ---------------------------------------------------------------- downloading

  const refresh = () => update(KINDS, { isAsked: true })

  function isOld(kind: SectionKind): boolean {
    const { data } = sections[kind]
    const age = data ? Date.now() - data.fetchedAt : Infinity
    // A date in the future comes from a clock that was wrong.
    return age > MAX_AGE_MS || age < 0
  }

  /** For each opening. Missing folders are asked for again there only: the whole list comes with them. */
  const refreshStale = () => update(KINDS.filter((kind) => isOld(kind) || sections[kind].data?.foldersMissing))

  watch(serverReturns, async () => {
    // The update that failed may still be running for the other sections.
    await Promise.all(Object.values(current?.downloads ?? {}))
    void update(KINDS.filter((kind) => sections[kind].error?.code === 'server_stopped'))
  })

  async function update(kinds: readonly SectionKind[], { isAsked = false } = {}): Promise<void> {
    const opened = current
    if (!opened || kinds.length === 0) return
    const { downloads } = opened
    // A playlist is a single file: its three sections always come together.
    const missing = (opened.account.kind === 'm3u' ? KINDS : kinds).filter((kind) => !downloads[kind])
    if (missing.length > 0) {
      const started = start(opened, missing, isAsked)
      const all = Promise.all(started).then((errors) => {
        for (const kind of missing) delete downloads[kind]
        if (opened !== current) return
        const failures = errors.filter((error) => error !== null)
        const refusal = failures.find(isRefusal)
        opened.onUpdated(refusal ?? (failures.length < errors.length ? null : failures[0]))
      })
      for (const kind of missing) downloads[kind] = all
    }
    await Promise.all(kinds.map((kind) => downloads[kind]))
  }

  /** One promise per download, which gives its error instead of rejecting. */
  function start(opened: Opened, kinds: readonly SectionKind[], isAsked: boolean): Promise<AppError | null>[] {
    for (const kind of kinds) {
      const state = sections[kind]
      if (state.data) state.refreshing = true
      else Object.assign(state, { status: 'loading', error: null })
    }
    const settle = async (download: Promise<void>, concerned: readonly SectionKind[]) => {
      try {
        await download
        return null
      } catch (cause) {
        const error = cause instanceof AppError ? cause : new AppError('unknown')
        if (opened === current) {
          for (const kind of concerned) {
            const state = sections[kind]
            Object.assign(state, { status: state.data ? 'ready' : 'error', refreshing: false, error })
          }
        }
        return error
      }
    }
    if (opened.account.kind === 'm3u') return [settle(downloadPlaylist(opened), kinds)]
    return kinds.map((kind) => settle(downloadSection(opened, kind, isAsked), [kind]))
  }

  async function downloadSection(opened: Opened, kind: SectionKind, isAsked: boolean) {
    if (opened.account.kind !== 'xtream') return
    const { fetchBytes } = getPlatform()
    const bytes = await fetchSection((url, options) => opened.limit(() => fetchBytes(url, options)), opened.account, kind, opened.abort.signal)
    const options = {
      secrets: accountSecrets(opened.account),
      // Most often a passing failure of the server. Asked twice in a row, the user means it.
      refuseEmpty: Boolean(sections[kind].data?.items.length) && !(isAsked && opened.emptied.has(kind)),
    }
    const isAccepted = await opened.worker.parseSection(kind, bytes, options, (section) => {
      // A series may have new episodes.
      for (const key of opened.details.keys()) if (key.startsWith(`${kind}:`)) opened.details.delete(key)
      publish(opened, section)
    })
    if (!isAccepted) {
      if (isAsked) opened.emptied.add(kind)
      throw new AppError('http', 'empty list')
    }
    opened.emptied.delete(kind)
    void saveSections(opened, [kind])
  }

  async function downloadPlaylist(opened: Opened) {
    if (opened.account.kind !== 'm3u' || !opened.account.url) throw new AppError('bad_credentials')
    const { worker, sections: loaded } = await loadPlaylist(getPlatform().fetchBytes, opened.account.url, opened.abort.signal)
    if (opened !== current) return worker.dispose()
    const previous = opened.worker
    opened.worker = worker
    previous.dispose()
    // The ids may lead to other episodes now.
    opened.details.clear()
    for (const kind of KINDS) publish(opened, loaded[kind])
    void saveSections(opened, KINDS)
  }

  // ---------------------------------------------------------------- reading

  const itemsById = new WeakMap<CatalogSection, Map<string, CatalogItem>>()

  function itemById(kind: SectionKind, id: string): CatalogItem | undefined {
    const { data } = sections[kind]
    if (!data) return undefined
    let index = itemsById.get(data)
    if (!index) {
      index = new Map()
      for (const item of data.items) index.set(item.id, item)
      itemsById.set(data, index)
    }
    return index.get(id)
  }

  const hiddenIn = (kind: SectionKind) => new Set(sources.value.hiddenCategories()[kind])

  const categoriesOf = (kind: SectionKind) => computed(() => {
    const hidden = hiddenIn(kind)
    return sections[kind].data?.categories.filter(({ id }) => !hidden.has(id)) ?? []
  })
  const categories = { live: categoriesOf('live'), movie: categoriesOf('movie'), series: categoriesOf('series') }

  const ratedOf = (kind: SectionKind) => computed(() => sections[kind].data?.items.some(({ rating }) => rating !== undefined) ?? false)
  const rated = { live: ratedOf('live'), movie: ratedOf('movie'), series: ratedOf('series') }

  const orders = new WeakMap<CatalogSection, Partial<Record<SortOption, Uint32Array>>>()
  const lists = new WeakMap<CatalogSection, Map<string, readonly CatalogItem[]>>()
  const EMPTY: readonly CatalogItem[] = markRaw([])

  function list(kind: SectionKind, categoryId: string | null, sort: SortOption): readonly CatalogItem[] {
    const { data } = sections[kind]
    if (!data) return EMPTY
    // Opening a hidden folder on purpose still shows what it holds.
    const hidden = categoryId === null ? hiddenIn(kind) : new Set<string>()
    const known = getOrCreate(lists, data, () => new Map<string, readonly CatalogItem[]>())
    return remember(known, JSON.stringify([sort, categoryId, ...hidden]), MAX_LISTS, () => {
      const cachedOrders = getOrCreate(orders, data, (): Partial<Record<SortOption, Uint32Array>> => ({}))
      const order = (cachedOrders[sort] ??= orderBy(data, sort))
      const result: CatalogItem[] = []
      for (const index of order) {
        const item = data.items[index]
        if (categoryId === null ? hidden.size === 0 || !isHidden(item, hidden) : isInCategory(item, categoryId)) result.push(item)
      }
      return markRaw(result)
    })
  }

  async function search({ text, kind, categoryId, limitPerKind }: SearchQuery): Promise<SearchResult> {
    // Plain copies: a reactive object cannot be sent to the Worker.
    const query: SearchQuery = {
      text, limitPerKind, ...(kind ? { kind } : {}), ...(categoryId !== undefined ? { categoryId } : {}),
    }
    const hidden = sources.value.hiddenCategories()
    const options = {
      favorites: [...sources.value.favoriteKeys()],
      hidden: { live: [...hidden.live], movie: [...hidden.movie], series: [...hidden.series] },
    }
    const opened = current
    for (;;) {
      if (!opened || opened !== current) throw new AppError('cancelled')
      const { worker } = opened
      try {
        return await worker.search(query, options)
      } catch (error) {
        // A playlist update replaces the Worker: ask the new one.
        if (worker === opened.worker) throw error
      }
    }
  }

  // ---------------------------------------------------------------- details

  async function movieDetail(id: string, signal?: AbortSignal): Promise<MovieDetail> {
    if (account.value?.kind === 'm3u') {
      const { ext, year, poster } = playlistItem('movie', id)
      return { ...(ext ? { ext } : {}), ...(year ? { year } : {}), ...(poster ? { poster } : {}) }
    }
    return fetchDetail(`movie:${id}`, fetchMovieDetail, id, (detail) => Object.keys(detail).length === 0, signal)
  }

  async function seriesDetail(id: string, signal?: AbortSignal): Promise<SeriesDetail> {
    if (account.value?.kind === 'm3u') {
      const { year, poster } = playlistItem('series', id)
      const episodes = sections.series.data?.m3uEpisodes?.[id] ?? []
      return { seasons: groupBySeason(episodes), ...(year ? { year } : {}), ...(poster ? { poster } : {}) }
    }
    return fetchDetail(`series:${id}`, fetchSeriesDetail, id, (detail) => detail.seasons.length === 0, signal)
  }

  function playlistItem(kind: SectionKind, id: string): CatalogItem {
    const item = itemById(kind, id)
    if (!item) throw new AppError('not_in_playlist')
    return item
  }

  /** `key` holds the kind: a film and a series can have the same id. */
  async function fetchDetail<T extends MovieDetail | SeriesDetail>(
    key: string,
    load: (fetchBytes: ReturnType<typeof getPlatform>['fetchBytes'], access: Extract<Account, { kind: 'xtream' }>, id: string, signal: AbortSignal) => Promise<T>,
    id: string,
    isEmpty: (detail: T) => boolean,
    signal?: AbortSignal,
  ): Promise<T> {
    const opened = current
    if (opened?.account.kind !== 'xtream') throw new AppError('cancelled')
    const known = opened.details.get(key) as T | undefined
    if (known) {
      touch(opened.details, key, known, MAX_DETAILS)
      return known
    }
    const both = signal ? AbortSignal.any([opened.abort.signal, signal]) : opened.abort.signal
    const detail = await load(getPlatform().fetchBytes, opened.account, id, both)
    if (both.aborted) throw new AppError('cancelled')
    if (!isEmpty(detail)) touch(opened.details, key, detail, MAX_DETAILS)
    return detail
  }

  return {
    sections,
    visibleCategories: (kind: SectionKind) => categories[kind].value,
    hasRatings: (kind: SectionKind) => rated[kind].value,
    refresh, itemById, list, search, movieDetail, seriesDetail,
    // For the session store and the TV guide only.
    account, open, close, refreshStale,
  }
})

/**
 * Indices of the items in the wanted order. For ratings and dates, each item becomes one number: its value,
 * then its rank by name for the ties. Sorting numbers takes about 10 ms for 150,000 items, a comparison
 * function ten times more.
 */
function orderBy({ items, orderByName }: CatalogSection, sort: SortOption): Uint32Array {
  if (sort === 'name_asc') return orderByName
  if (sort === 'name_desc') return orderByName.slice().reverse()

  const count = orderByName.length
  // A playlist has no dates, but new entries are added at its end.
  if (sort === 'recent' && !items.some(({ addedAt }) => addedAt !== undefined)) return Uint32Array.from(items, (_, i) => count - 1 - i)

  const keys = new Float64Array(count)
  for (let rank = 0; rank < count; rank++) {
    const item = items[orderByName[rank]]
    // Bounded so that the whole number stays exact.
    const value = sort === 'rating' ? Math.round((item.rating ?? 0) * 100) : Math.min(item.addedAt ?? 0, 2 ** 33)
    keys[rank] = value * count + (count - 1 - rank)
  }
  keys.sort()
  const order = new Uint32Array(count)
  for (let i = 0; i < count; i++) order[i] = orderByName[count - 1 - (keys[count - 1 - i] % count)]
  return order
}

function groupBySeason(episodes: readonly CatalogEpisode[]): SeriesDetail['seasons'] {
  const seasons = new Map<number, CatalogEpisode[]>()
  for (const episode of episodes) {
    const list = seasons.get(episode.season)
    if (list) list.push(episode)
    else seasons.set(episode.season, [episode])
  }
  return Array.from(seasons, ([number, list]) => ({ number, episodes: list })).sort((a, b) => a.number - b.number)
}

function getOrCreate<K extends object, V>(map: WeakMap<K, V>, key: K, create: () => V): V {
  let value = map.get(key)
  if (value === undefined) {
    value = create()
    map.set(key, value)
  }
  return value
}

/** Puts an entry last, and drops the oldest one beyond `max`. */
function touch<V>(map: Map<string, V>, key: string, value: V, max: number): void {
  map.delete(key)
  map.set(key, value)
  if (map.size > max) map.delete(map.keys().next().value!)
}

function remember<V>(map: Map<string, V>, key: string, max: number, create: () => V): V {
  const value = map.get(key) ?? create()
  touch(map, key, value, max)
  return value
}
