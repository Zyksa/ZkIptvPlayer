import { computed, onScopeDispose, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue'
import { AppError, type CatalogItem, type MovieDetail, type SavedMedia, type SeriesDetail } from '@/contracts'
import { mediaKey } from '@/domain/ids'
import { toSavedMedia } from '@/domain/media'
import { serverReturns } from '@/platform/server-return'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { useLibraryStore } from '@/stores/library'

interface Details { movie: MovieDetail; series: SeriesDetail }

export interface MediaDetailState<T> {
  /** What the lists know. Undefined while the catalog loads, or when it no longer has this content. */
  item: ComputedRef<CatalogItem | undefined>
  /** From the catalog, else from the favourites, folders and history of the user. */
  media: ComputedRef<SavedMedia | undefined>
  /** The catalog is there, without this content. */
  isMissing: ComputedRef<boolean>
  /** The catalog could not be loaded, and nothing else tells what this content is. */
  isUnreachable: ComputedRef<boolean>
  detail: Readonly<Ref<T | null>>
  error: Readonly<Ref<AppError | null>>
  isLoading: ComputedRef<boolean>
  /** A new attempt runs while the error is still on screen. */
  isRetrying: Readonly<Ref<boolean>>
  retry(): void
}

/**
 * Page of a film or a series. What is already known shows at once and the rest follows. Another id, or
 * leaving the page, cancels the request: a late answer never lands under another title.
 */
export function useMediaDetail<K extends keyof Details>(kind: K, id: () => string): MediaDetailState<Details[K]> {
  const catalog = useCatalogStore()
  const library = useLibraryStore()
  const history = useHistoryStore()

  const section = catalog.sections[kind]
  const item = computed(() => catalog.itemById(kind, id()))
  const isMissing = computed(() => section.data !== null && !item.value)
  const isUnreachable = computed(() => !media.value && section.data === null && section.status === 'error')
  const media = computed(() => (item.value ? toSavedMedia(item.value) : savedMedia()))

  function savedMedia(): SavedMedia | undefined {
    const key = mediaKey(kind, id())
    const known = [...library.favorites, ...library.folders.flatMap((folder) => folder.items)].find((saved) => saved.key === key)
    if (known) return known
    const played = history.entries.find((entry) => entry.key === key)?.media
    if (played?.kind !== 'episode') return played
    if (!played.seriesTitle) return undefined
    return { key, kind, id: id(), title: played.seriesTitle, ...(played.poster ? { poster: played.poster } : {}) }
  }

  const detail: Ref<Details[K] | null> = shallowRef(null)
  const error = shallowRef<AppError | null>(null)
  const isRetrying = ref(false)
  let request: AbortController | null = null

  /** What the answer depends on, null while there is nothing to ask. A playlist holds the episodes itself. */
  const source = computed(() => {
    const { account } = catalog
    if (!account || isMissing.value) return null
    return account.kind === 'm3u' ? section.data : account.id
  })

  async function load(wanted: string) {
    request?.abort()
    const mine = new AbortController()
    request = mine
    try {
      const answer = kind === 'movie' ? await catalog.movieDetail(wanted, mine.signal) : await catalog.seriesDetail(wanted, mine.signal)
      if (mine.signal.aborted) return
      detail.value = answer as Details[K]
      error.value = null
    } catch (cause) {
      const failure = cause instanceof AppError ? cause : new AppError('unknown')
      // "cancelled" without a new request: the account is being closed, or opened again.
      if (mine.signal.aborted || failure.code === 'cancelled') return
      // A detail already on screen was only being updated.
      if (!detail.value) error.value = failure
    }
    isRetrying.value = false
  }

  watch([id, source, () => section.data], ([wanted, from, data], [previous, previousFrom, previousData] = [undefined, null, null]) => {
    const isUpdated = data !== null && previousData !== null && data !== previousData
    // The catalog only arrives: the request does not depend on it.
    if (wanted === previous && from === previousFrom && !isUpdated) return
    if (wanted !== previous) {
      detail.value = null
      error.value = null
      isRetrying.value = false
    }
    if (from === null) request?.abort()
    else void load(wanted)
  }, { immediate: true })
  watch(serverReturns, () => {
    if (error.value?.code === 'server_stopped' && source.value !== null) void load(id())
  })
  onScopeDispose(() => request?.abort())

  /** A playlist that never came has no other source. */
  const failure = computed(() => error.value ?? (source.value === null && section.status === 'error' ? section.error : null))

  return {
    item, media, isMissing, isUnreachable, detail,
    error: computed(() => failure.value ?? (isUnreachable.value ? section.error : null)),
    isLoading: computed(() => !detail.value && !failure.value && !isMissing.value),
    isRetrying,
    retry() {
      isRetrying.value = true
      if (source.value !== null) void load(id())
      if (section.data === null) void catalog.refresh().finally(() => { isRetrying.value = false })
    },
  }
}
