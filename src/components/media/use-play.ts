import { ref } from 'vue'
import { AppError, type CatalogItem, type MediaKey, type SavedMedia } from '@/contracts'
import { seriesTarget } from '@/composables/series-target'
import { errorMessage } from '@/domain/messages'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { usePlaybackStore } from '@/stores/playback'
import { useToast } from '@/ui'

/** Series whose episode list is being read, before the playback itself can start. */
const searchedKey = ref<MediaKey | null>(null)
let request = 0

/** What the Play buttons of all the cards do. A series starts at the episode where it was left. */
export function usePlay() {
  const playback = usePlaybackStore()
  const history = useHistoryStore()
  const catalog = useCatalogStore()
  const toast = useToast()

  function isOpening({ key, kind, id }: SavedMedia): boolean {
    const { openingKey } = playback
    return searchedKey.value === key || openingKey === key
      || (kind === 'series' && !!openingKey?.startsWith(`episode:${id}:`))
  }

  /** `siblings`: for a channel, the list on screen, which "previous" and "next" go through. */
  async function play(media: SavedMedia, options: { siblings?: readonly CatalogItem[]; startAt?: number } = {}): Promise<void> {
    if (isOpening(media)) return
    const mine = ++request
    searchedKey.value = null
    if (media.kind !== 'series') return playback.play(media, options)

    const last = history.lastEpisode(media.id)
    // After an episode seen to the end, the list tells which one follows.
    const isLastFinished = history.isLastEpisodeFinished(media.id)
    if (last && !isLastFinished) return playback.play(last, options)

    searchedKey.value = media.key
    try {
      const { seasons } = await catalog.seriesDetail(media.id)
      // Something else was started meanwhile, from here or from another screen.
      if (mine !== request || playback.openingKey) return
      const target = seriesTarget(media, seasons, { last, isLastFinished, mark: history.mark, resumePosition: history.resumePosition })
      if (!target) toast.show({ message: `Aucun épisode disponible : ${media.title}`, tone: 'error' })
      else await playback.play(target.episode, target.isOver ? { ...options, startAt: 0 } : options)
    } catch (error) {
      const cancelled = error instanceof AppError && error.code === 'cancelled'
      if (mine === request && !cancelled) toast.show({ message: errorMessage(error), tone: 'error' })
    } finally {
      if (mine === request) searchedKey.value = null
    }
  }

  return { play, isOpening }
}
