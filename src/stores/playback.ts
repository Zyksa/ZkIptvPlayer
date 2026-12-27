import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { AppError } from '@/contracts'
import type {
  Account, CatalogEpisode, CatalogItem, MediaKey, PlaybackSources, PlaybackStore, Preferences, SavedMedia,
  VlcCommand, VlcQueueItem, VlcSession,
} from '@/contracts'
import { findEpisode, nextEpisode } from '@/domain/episodes'
import { episodeLabel, episodeToSavedMedia, toSavedMedia } from '@/domain/media'
import { getPlatform } from '@/platform'
import { resolveStreamUrl } from '@/provider'
import { activeAccount } from './account-data'
import { recordVlcSession, useHistoryStore } from './history'
import { findQueued, forgetOrphanQueues, rememberQueue } from './play-queues'
import { usePreferencesStore } from './preferences'

const REPEAT_LIMIT_MS = 2_000
/** Without the episode list by then, the chosen episode plays alone. */
const EPISODES_LIMIT_MS = 6_000
/** The local server accepts 200 items and 512 KB, a margin being kept for the rest of the request. */
const MAX_QUEUE = 200
const MAX_QUEUE_BYTES = 480 * 1024
const CACHING_MS: Record<Preferences['bufferLevel'], number> = { short: 600, normal: 1_500, long: 4_000, very_long: 10_000 }

let sources: PlaybackSources | null = null

/** Call it once at startup, before the first playback. */
export function configurePlayback(next: PlaybackSources): void {
  sources = next
}

/** A content and what is needed to build its address. */
interface Playable { media: SavedMedia; source?: CatalogItem | CatalogEpisode }

function isActive(session: VlcSession): boolean {
  return session.phase === 'opening' || session.phase === 'playing' || session.phase === 'paused'
}

function toAppError(error: unknown): AppError {
  return error instanceof AppError ? error : new AppError('unknown')
}

function vlcTitle({ title, seriesTitle, season, episode }: SavedMedia): string {
  const number = season !== undefined && episode !== undefined ? episodeLabel(season, episode) : undefined
  return [seriesTitle, number, title].filter(Boolean).join(' - ')
}

/**
 * The chosen episode, or the one after it when it was removed, then the following ones across seasons. One more than the queue: the last of it has a next too.
 */
async function listEpisodes(media: SavedMedia): Promise<Playable[]> {
  const alone = [{ media }]
  if (!sources || !media.seriesId) return alone
  const { seriesId } = media
  const detail = await sources.seriesDetail(seriesId).catch(() => null)
  const episodes = detail?.seasons.flatMap((season) => season.episodes) ?? []
  let episode = findEpisode(episodes, media) ?? nextEpisode(episodes, media)
  if (!episode) return alone
  const known = sources.itemById('series', seriesId)
  const poster = media.poster ?? known?.poster
  const series = { id: seriesId, title: media.seriesTitle ?? known?.title ?? '', ...(poster ? { poster } : {}) }
  const playables: Playable[] = []
  while (episode && playables.length <= MAX_QUEUE) {
    const next = { media: episodeToSavedMedia(series, episode), source: episode }
    playables.push(next)
    episode = nextEpisode(episodes, next.media)
  }
  return playables
}

function buildVlcQueue(account: Account, playables: Playable[]): VlcQueueItem[] {
  const queue: VlcQueueItem[] = []
  const encoder = new TextEncoder()
  let bytes = 0
  for (const { media, source } of playables.slice(0, MAX_QUEUE)) {
    let item: VlcQueueItem
    try {
      item = { key: media.key, url: resolveStreamUrl(account, media, source), title: vlcTitle(media) }
    } catch (error) {
      // A later episode without an address only shortens the queue.
      if (queue.length === 0) throw error
      break
    }
    bytes += encoder.encode(JSON.stringify(item)).length + 1
    if (queue.length > 0 && bytes > MAX_QUEUE_BYTES) break
    queue.push(item)
  }
  return queue
}

export const usePlaybackStore = defineStore('playback', () => {
  const history = useHistoryStore()
  const preferences = usePreferencesStore()

  const current = ref<PlaybackStore['current']>(null)
  const error = ref<AppError | null>(null)
  /** From the click to the answer of the local server, then until the first image. */
  const requestedKey = ref<MediaKey | null>(null)
  const startingKey = ref<MediaKey | null>(null)
  const openingKey = computed(() => requestedKey.value ?? startingKey.value)

  const siblings = shallowRef<readonly CatalogItem[]>([])
  const channelIndex = computed(() => {
    const media = current.value?.media
    return media?.kind === 'live' ? siblings.value.findIndex((item) => item.id === media.id) : -1
  })
  /** false after a reload: the list the channel was chosen from is no longer known. */
  const canZap = computed(() => channelIndex.value >= 0 && siblings.value.length > 1)

  let lastRequest: { key: MediaKey; startAt: number | 'resume'; at: number } | null = null
  /** Bumped by whatever makes a pending `play` pointless. */
  let generation = 0
  /** Bumped when an order ends: a state read before that describes the past. */
  let orders = 0
  let pendingOrders = 0
  let lastOrder: Promise<unknown> = Promise.resolve()
  /** Session shown in `current`. An old session that already ended is never shown. */
  let shown: VlcSession | null = null
  /** VLC did not open: `current` describes what was asked for, not a session. */
  let launchFailed = false

  const vlc = () => getPlatform().vlc

  function forgetCurrent() {
    current.value = null
    requestedKey.value = null
    startingKey.value = null
    shown = null
    launchFailed = false
  }

  // Watching the id: editing the connection of the same account must not stop anything.
  watch(() => activeAccount.value?.id, () => {
    generation += 1
    siblings.value = []
    lastRequest = null
    error.value = null
    forgetCurrent()
  }, { flush: 'sync' })

  /** One order at a time, so that of several quick clicks only the first and the last reach VLC. */
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    pendingOrders += 1
    const result = lastOrder.then(task).finally(() => {
      pendingOrders -= 1
      orders += 1
    })
    lastOrder = result.catch(() => {})
    return result
  }

  /** Shows a session of the active account. */
  function present(session: VlcSession | null) {
    const mine = session !== null && session.scope === activeAccount.value?.id
    const seenHere = mine && shown?.id === session.id
    // Kept until dismissed: a failure to explain, or an episode whose next one can still be started.
    const next = mine ? findQueued(session.scope, session.currentKey)?.next ?? null : null
    const visible = mine && (isActive(session)
      || (seenHere && (session.phase === 'failed' || (session.phase === 'ended' && next !== null))))
    if (!visible) {
      if (!launchFailed) {
        const kept = seenHere ? session : null
        forgetCurrent()
        // Playback may resume in the VLC window, then fail.
        shown = kept
      }
      return
    }
    const media = findQueued(session.scope, session.currentKey)?.media
      ?? history.entries.find((entry) => entry.media.key === session.currentKey)?.media
    if (!media) return forgetCurrent()
    shown = session
    launchFailed = false
    startingKey.value = session.phase === 'opening' ? session.currentKey : null
    // "Retry" must work at once.
    if (session.phase === 'failed') lastRequest = null
    current.value = {
      media, next, phase: session.phase, position: session.position, duration: session.duration, tracked: session.tracked,
    }
  }

  async function play(media: SavedMedia, options: Parameters<PlaybackStore['play']>[1] = {}): Promise<void> {
    const account = activeAccount.value
    if (!account || openingKey.value === media.key) return
    const { startAt: asked = 'resume' } = options
    // "From the beginning" right after "Resume" is not a double click.
    const isRepeated = lastRequest?.key === media.key && lastRequest.startAt === asked
    if (lastRequest && isRepeated && Math.abs(Date.now() - lastRequest.at) < REPEAT_LIMIT_MS) return

    lastRequest = { key: media.key, startAt: asked, at: Date.now() }
    const mine = ++generation
    const outdated = () => mine !== generation
    const isLive = media.kind === 'live'
    let startAt = isLive ? 0 : asked === 'resume' ? history.resumePosition(media.key) : Math.max(0, asked)
    // A retry comes without the list, and must not lose it.
    siblings.value = options.siblings ?? (siblings.value.some((item) => item.id === media.id) ? siblings.value : [])
    error.value = null
    requestedKey.value = media.key
    // From here on, the buttons are about the new content, not about the session it replaces.
    shown = null
    let opening: NonNullable<PlaybackStore['current']> = {
      media, phase: 'opening', position: startAt, duration: 0, tracked: true, next: null,
    }

    try {
      const remote = vlc()
      if (remote) current.value = opening
      const playables = await listPlayables(account, media, outdated)
      if (outdated()) return
      const items = playables.map((playable) => playable.media)
      const [first] = items
      // Another episode takes the place of one that was removed. The same one under a new id keeps its position.
      if (first.season !== media.season || first.episode !== media.episode) startAt = asked === 0 ? 0 : history.resumePosition(first.key)
      opening = { ...opening, media: first, position: startAt, next: items[1] ?? null }
      current.value = opening

      if (!remote) {
        rememberQueue(account.id, items)
        requestedKey.value = null
        return
      }

      const { autoPlayNext, hardwareDecoding, bufferLevel } = preferences.values
      const queue = buildVlcQueue(account, autoPlayNext ? playables : playables.slice(0, 1))
      const session = await enqueue(async () => {
        if (outdated()) return null
        // Written first: the page may be closed before VLC has finished opening.
        rememberQueue(account.id, items)
        const answer = await remote.play({
          scope: account.id,
          kind: isLive ? 'live' : 'vod',
          queue,
          startAt,
          options: { hardwareDecoding, networkCachingMs: CACHING_MS[bufferLevel] },
        })
        // Only given once by the server, whatever became of this request.
        if (answer.previous) recordVlcSession(answer.previous)
        recordVlcSession(answer.session)
        return answer.session
      })
      if (outdated()) return
      requestedKey.value = null
      launchFailed = false
      present(session)
    } catch (cause) {
      if (outdated()) return
      error.value = toAppError(cause)
      requestedKey.value = null
      startingKey.value = null
      lastRequest = null
      launchFailed = true
      current.value = { ...opening, phase: 'failed' }
    }
  }

  async function listPlayables(account: Account, media: SavedMedia, outdated: () => boolean): Promise<Playable[]> {
    if (media.kind === 'live' || media.kind === 'movie') return [{ media, source: sources?.itemById(media.kind, media.id) }]
    const listed = listEpisodes(media)
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<null>((resolve) => { timer = setTimeout(resolve, EPISODES_LIMIT_MS, null) })
    const episodes = await Promise.race([listed, late])
    clearTimeout(timer)
    if (episodes) return episodes
    // Too late for VLC, not for knowing which episode follows once this one is finished.
    void listed.then((found) => {
      if (outdated()) return
      rememberQueue(account.id, found.map((playable) => playable.media))
      if (current.value?.media.key === media.key) current.value.next ??= found[1]?.media ?? null
    })
    return [{ media }]
  }

  async function send(command: VlcCommand): Promise<void> {
    const remote = vlc()
    if (!remote) return
    const mine = generation
    try {
      const session = await enqueue(() => remote.command(command))
      if (session) recordVlcSession(session)
      // Of several quick commands, only the last answer tells where VLC is now.
      if (pendingOrders === 0 && mine === generation) present(session)
    } catch (cause) {
      if (mine === generation) error.value = toAppError(cause)
    }
  }

  async function playNext(): Promise<void> {
    if (vlc() && shown?.hasNext && isActive(shown)) return send({ type: 'next' })
    const next = current.value?.next
    if (next) await play(next)
  }

  async function zap(direction: 1 | -1): Promise<void> {
    if (!canZap.value) return
    const list = siblings.value
    const target = list[(channelIndex.value + direction + list.length) % list.length]
    await play(toSavedMedia(target), { siblings: list })
  }

  async function toggle(): Promise<void> {
    if (shown && isActive(shown)) await send({ type: 'toggle' })
  }

  /** Where VLC is now: the last reading is a few seconds old. */
  function livePosition(): number {
    if (!current.value) return 0
    const { phase, position, duration } = current.value
    const elapsed = phase === 'playing' && shown ? Math.max(0, Date.now() - shown.updatedAt) / 1000 : 0
    return duration > 0 ? Math.min(position + elapsed, duration) : position + elapsed
  }

  async function seekBy(seconds: number): Promise<void> {
    await seekTo(livePosition() + seconds)
  }

  async function seekTo(target: number): Promise<void> {
    if (!current.value || current.value.media.kind === 'live' || !shown || !isActive(shown)) return
    const { duration } = current.value
    const position = Math.max(0, duration > 0 ? Math.min(target, duration) : target)
    // Shown at once, and the next quick press starts from there.
    current.value.position = position
    shown = { ...shown, updatedAt: Date.now() }
    await send({ type: 'seek', position })
  }

  /** Also dismisses a failure. */
  async function stop(): Promise<void> {
    generation += 1
    const running = vlc() !== null && (openingKey.value !== null || (shown !== null && isActive(shown)))
    lastRequest = null
    error.value = null
    forgetCurrent()
    const remote = running ? vlc() : null
    if (!remote) return
    // Refused when nothing is open any more. If VLC does go on playing, the next reading shows it.
    await enqueue(async () => {
      const session = await remote.command({ type: 'stop' })
      if (session) recordVlcSession(session)
    }).catch(() => {})
  }

  /** Reads the state of VLC, saves what was played and refreshes `current`. Never throws. */
  async function syncVlc(): Promise<void> {
    if (!activeAccount.value) forgetOrphanQueues()
    let remote
    try {
      remote = vlc()
    } catch {
      return
    }
    if (!remote || pendingOrders > 0) return
    const startedIn = orders
    try {
      const session = await remote.status()
      if (startedIn !== orders || pendingOrders > 0) return
      if (session) recordVlcSession(session)
      // The list of episodes is being fetched: what VLC still plays is about to be replaced.
      if (requestedKey.value === null) present(session)
    } catch {
      if (startedIn !== orders || pendingOrders > 0) return
      // The local server is gone: nothing here is known to be true any more.
      if (!launchFailed && requestedKey.value === null) forgetCurrent()
    }
  }

  return { current, error, openingKey, canZap, play, playNext, zap, toggle, seekBy, seekTo, stop, syncVlc }
})
