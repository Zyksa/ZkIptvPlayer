import { computed } from 'vue'
import { defineStore } from 'pinia'
import type {
  AccountData, HistoryEntry, MediaKey, PlaybackSources, SavedMedia, VlcSession, WatchMark,
} from '@/contracts'
import { mediaKey } from '@/domain/ids'
import { episodeToSavedMedia } from '@/domain/media'
import { historyKey } from '@/storage'
import { activeAccount, activeData, changeAccountData, changeActiveData } from './account-data'
import { findQueued, readSyncPoint, writeSyncPoint } from './play-queues'

/** Below that, nothing is worth resuming. */
const MIN_POSITION_S = 10
const FINISHED_RATIO = 0.95
/** The local server keeps the exact position: rewriting everything on each reading would be a waste. */
const SAVE_EVERY_MS = 10_000
/** Series described per call to `completeFromCatalog`, one request each. */
const MAX_COMPLETED = 20

/** null for a date that version 1 did not keep. */
export function lastPlayedAt(entry: Pick<HistoryEntry, 'updatedAt'>): number | null {
  return entry.updatedAt > 0 ? entry.updatedAt : null
}

function resumePoint(mark: WatchMark | undefined): number {
  return mark && !mark.finished && mark.position >= MIN_POSITION_S ? Math.floor(mark.position) : 0
}

/** Entry of a content that was just started, or that comes next. */
function entryAt(data: AccountData, media: SavedMedia, at: number): HistoryEntry {
  const mark = data.watched[media.key]
  return {
    key: historyKey(media),
    media,
    position: resumePoint(mark),
    duration: mark?.duration ?? 0,
    // An episode already seen makes its series current again; a film stays seen until it is really watched again.
    finished: media.kind === 'movie' && mark?.finished === true,
    updatedAt: at,
  }
}

/** A date still to come was written while the clock of the computer ran ahead: it must not freeze the history. */
const isNewer = (known: number, than: number) => known > than && known <= Date.now()

function withEntry(data: AccountData, entry: HistoryEntry): AccountData {
  const known = data.history.find((other) => other.key === entry.key)
  // Something more recent was played, from another tab for instance.
  if (known && isNewer(known.updatedAt, entry.updatedAt)) return data
  return { ...data, history: [entry, ...data.history.filter((other) => other !== known)] }
}

interface Progress { key: MediaKey; position: number; duration: number; updatedAt: number }

/** `media` is null when only the key is known: the mark is still worth keeping. */
function withProgress(data: AccountData, progress: Progress, media: SavedMedia | null, next: SavedMedia | null): AccountData {
  const { key, position, updatedAt } = progress
  const known = data.watched[key]
  if (!(position >= MIN_POSITION_S) || (known && isNewer(known.updatedAt, updatedAt))) return data
  const duration = progress.duration > 0 ? progress.duration : known?.duration ?? 0
  const mark: WatchMark = { position, duration, finished: duration > 0 && position / duration >= FINISHED_RATIO, updatedAt }
  const marked = { ...data, watched: { ...data.watched, [key]: mark } }
  if (!media) return marked
  return withEntry(marked, mark.finished && next
    ? entryAt(marked, next, updatedAt)
    : { key: historyKey(media), media, ...mark })
}

/**
 * Copies what VLC played into the data of the account it was started from, active or not.
 * Repeating it with the same session changes nothing: an entry removed since does not come back.
 */
export function recordVlcSession(session: VlcSession): void {
  const { scope, currentKey, phase } = session
  const point = readSyncPoint(scope, session.id)
  // A position asked for while opening is not a position reached.
  const settled = phase !== 'opening' && phase !== 'failed'
  const current = session.positions.find((entry) => entry.key === currentKey)
  const started = settled && (phase !== 'closed' || current !== undefined)
  const starts = started && point.started !== currentKey

  // The clock was moved back since the last copy: what is dated before now is new, although it looks older.
  const wentBack = point.at > Date.now()
  const isFresh = (at: number) => at > point.at || (wentBack && at <= Date.now())
  const fresh = session.positions
    .filter((entry) => isFresh(entry.updatedAt) && (settled || entry.key !== currentKey))
    .sort((a, b) => Number(a.key === currentKey) - Number(b.key === currentKey) || a.updatedAt - b.updatedAt)
  if (!starts && fresh.length === 0) return
  const justMoving = !starts && (phase === 'playing' || phase === 'paused') && fresh.every((entry) => entry.key === currentKey)
  if (justMoving && !wentBack && fresh[0].updatedAt - point.at < SAVE_EVERY_MS) return

  changeAccountData(scope, (stored) => {
    const describe = (key: MediaKey) => findQueued(scope, key)
      ?? { media: stored.history.find((entry) => entry.media.key === key)?.media ?? null, next: null }

    let data = stored
    const start = () => {
      const { media } = describe(currentKey)
      if (starts && media) data = withEntry(data, entryAt(data, media, current?.updatedAt ?? session.updatedAt))
    }
    if (session.kind === 'live') {
      start()
      return data
    }
    for (const entry of fresh) {
      if (entry.key === currentKey) start()
      const { media, next } = describe(entry.key)
      data = withProgress(data, entry, media, next)
    }
    if (!fresh.some((entry) => entry.key === currentKey)) start()
    return data
  })
  writeSyncPoint(scope, {
    session: session.id,
    at: fresh.reduce((latest, entry) => Math.max(latest, entry.updatedAt), wentBack ? 0 : point.at),
    started: started ? currentKey : point.started,
  })
}

export const useHistoryStore = defineStore('history', () => {
  const entries = computed(() => activeData.value.history)
  const recentChannels = computed(() => entries.value.filter((entry) => entry.media.kind === 'live'))
  // A series stays there from its first episode on: the point is to find that episode again,
  // even when its position could not be read. A film without a position has nothing to resume.
  const resumable = computed(() => entries.value.filter((entry) =>
    !entry.finished && (entry.media.kind === 'episode' || (entry.media.kind === 'movie' && entry.position >= MIN_POSITION_S))))

  // The player saves one last time while closing, sometimes after the account has changed.
  let lastStart: { key: MediaKey; accountId: string } | null = null

  function mark(key: MediaKey): WatchMark | undefined {
    return activeData.value.watched[key]
  }

  function resumePosition(key: MediaKey): number {
    return resumePoint(mark(key))
  }

  function seriesEntry(seriesId: string): HistoryEntry | undefined {
    const key = mediaKey('series', seriesId)
    return entries.value.find((entry) => entry.key === key)
  }

  /** Episode to offer for this series: the last one started, or the one after it once finished. */
  function lastEpisode(seriesId: string): SavedMedia | undefined {
    const media = seriesEntry(seriesId)?.media
    return media?.kind === 'episode' ? media : undefined
  }

  const isLastEpisodeFinished = (seriesId: string) => seriesEntry(seriesId)?.finished === true

  /** Call it at the first image, not at the click: a dead stream must not count as watched. */
  function recordStart(media: SavedMedia) {
    if (!activeAccount.value || media.kind === 'series') return
    lastStart = { key: media.key, accountId: activeAccount.value.id }
    changeActiveData((data) => withEntry(data, entryAt(data, media, Date.now())))
  }

  function recordProgress(media: SavedMedia, position: number, duration: number) {
    const accountId = lastStart?.key === media.key ? lastStart.accountId : activeAccount.value?.id
    if (!accountId || (media.kind !== 'movie' && media.kind !== 'episode')) return
    const next = findQueued(accountId, media.key)?.next ?? null
    changeAccountData(accountId, (data) =>
      withProgress(data, { key: media.key, position, duration, updatedAt: Date.now() }, media, next))
  }

  function removeWhere(isEntry: (entry: HistoryEntry) => boolean, isMark: (key: MediaKey, mark: WatchMark) => boolean): () => void {
    const accountId = activeAccount.value?.id
    if (!accountId) return () => {}
    let history: HistoryEntry[] = []
    let marks: [MediaKey, WatchMark][] = []
    changeAccountData(accountId, (data) => {
      history = data.history.filter(isEntry)
      marks = Object.entries(data.watched).filter(([key, value]) => isMark(key, value))
      const removed = new Set(marks.map(([key]) => key))
      return {
        ...data,
        history: data.history.filter((entry) => !history.includes(entry)),
        watched: Object.fromEntries(Object.entries(data.watched).filter(([key]) => !removed.has(key))),
      }
    })
    return () => changeAccountData(accountId, (data) => ({
      ...data,
      history: [...data.history, ...history.filter((entry) => !data.history.some((known) => known.key === entry.key))],
      watched: { ...Object.fromEntries(marks), ...data.watched },
    }))
  }

  /** Leaves nothing to resume for this content. Episodes seen to the end stay marked as seen. */
  function remove(key: MediaKey): () => void {
    const episodes = key.startsWith('series:') ? `episode:${key.slice('series:'.length)}:` : null
    return removeWhere(
      (entry) => entry.key === key,
      (markKey, value) => !value.finished && (episodes ? markKey.startsWith(episodes) : markKey === key),
    )
  }

  function clear(): () => void {
    return removeWhere(() => true, () => true)
  }

  /**
   * Gives a series title and an episode number to entries of version 1 that only know "Saison 5".
   * Call it once the catalog is ready. What is completed is saved, so it is not asked for again.
   */
  async function completeFromCatalog(sources: PlaybackSources): Promise<void> {
    const accountId = activeAccount.value?.id
    if (!accountId) return
    const incomplete = entries.value.filter(({ media }) =>
      media.kind === 'episode' && (!media.seriesTitle || media.episode === undefined))

    for (const { key, media } of incomplete.slice(0, MAX_COMPLETED)) {
      const series = media.seriesId ? sources.itemById('series', media.seriesId) : undefined
      if (!series) continue
      const detail = await sources.seriesDetail(series.id).catch(() => null)
      if (activeAccount.value?.id !== accountId) return
      const episode = detail?.seasons.flatMap((season) => season.episodes).find(({ id }) => id === media.id)
      const poster = media.poster ?? series.poster
      const complete: SavedMedia = episode
        ? episodeToSavedMedia(series, episode)
        : { ...media, seriesTitle: media.seriesTitle ?? series.title, ...(poster ? { poster } : {}) }
      changeAccountData(accountId, (data) => ({
        ...data,
        history: data.history.map((entry) =>
          entry.key === key && entry.media.key === media.key ? { ...entry, media: complete } : entry),
      }))
      // The provider does not answer: the other series would fail as well.
      if (!detail) return
    }
  }

  return {
    entries, resumable, recentChannels,
    mark, resumePosition, lastEpisode, isLastEpisodeFinished, recordStart, recordProgress, remove, clear, completeFromCatalog,
  }
})
