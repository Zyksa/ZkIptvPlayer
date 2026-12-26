import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { PlayableMedia } from '@/types/iptv'

const STORAGE_KEY = 'zkplayer_series_progress_v1'

interface LastEpisode {
  mediaId: string
  seasonNum: number
}

function loadLastEpisodes(): Record<string, LastEpisode> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(([, entry]) =>
        typeof entry?.mediaId === 'string' && typeof entry?.seasonNum === 'number'
      )
    )
  } catch {
    return {}
  }
}

// Last episode started per series. Kept apart from the watch history, which
// needs a playback position that VLC never reports back in web mode.
export const useSeriesProgressStore = defineStore('seriesProgress', () => {
  const lastEpisodes = ref<Record<string, LastEpisode>>(loadLastEpisodes())

  function record(media: PlayableMedia) {
    if (media.type !== 'series' || media.seriesId === undefined || media.seasonNum === undefined) return
    lastEpisodes.value[media.seriesId] = { mediaId: media.id, seasonNum: media.seasonNum }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lastEpisodes.value))
    } catch (e) {
      // Full or blocked storage must never stop playback: the season is still
      // remembered until the app closes.
      console.warn('[seriesProgress] not saved:', e)
    }
  }

  function seasonToOpen(seriesId: number, seasons: number[]): number | undefined {
    const lastSeason = lastEpisodes.value[seriesId]?.seasonNum
    return lastSeason !== undefined && seasons.includes(lastSeason) ? lastSeason : seasons[0]
  }

  function isLastWatched(media: Pick<PlayableMedia, 'id' | 'seriesId'>): boolean {
    return media.seriesId !== undefined && lastEpisodes.value[media.seriesId]?.mediaId === media.id
  }

  return { record, seasonToOpen, isLastWatched }
})
