import { computed, onScopeDispose, readonly, ref, watch, type ComputedRef, type Ref } from 'vue'
import { AppError, type Preferences, type SavedMedia } from '@/contracts'
import { getPlatform } from '@/platform'
import { useCatalogStore } from '@/stores/catalog'
import { useHistoryStore } from '@/stores/history'
import { usePlaybackStore } from '@/stores/playback'
import { usePreferencesStore } from '@/stores/preferences'
import { createPlayerEngine, type PlayerEngine } from './engine'
import { resolveStream } from './resolve-stream'
import type { PlayerState } from './types'
import { useAudioBoost } from './useAudioBoost'
import { useFullscreen, type Fullscreen } from './useFullscreen'
import { usePictureInPicture, type PictureInPicture } from './usePictureInPicture'
import { usePlayerProgress } from './usePlayerProgress'

export interface Player extends Pick<
  PlayerEngine, 'toggle' | 'play' | 'pause' | 'seekTo' | 'seekBy' | 'selectAudioTrack' | 'selectSubtitleTrack' | 'retry' | 'tryAnother'
> {
  readonly state: Readonly<PlayerState>
  /** What the engine plays. null: nothing. */
  media: ComputedRef<SavedMedia | null>
  /** Volume, mute, speed and boost are remembered from one playback to the next. */
  setVolume(volume: number): void
  toggleMute(): void
  setSpeed(speed: Preferences['speed']): void
  boost: { isOn: ComputedRef<boolean>; toggle(): void }
  fullscreen: Fullscreen
  pictureInPicture: PictureInPicture
  /** Hands the content over to VLC, then closes the player. On failure, gives the error and plays on. */
  openInVlc(): Promise<AppError | null>
  isOpeningVlc: Readonly<Ref<boolean>>
  /** Saves the position and forgets the content: `playback.current` becomes null. */
  close(): void
}

/**
 * Plays whatever `playback.current` holds, in this video element. Desktop mode only.
 * To be called once, by the player screen.
 */
export function usePlayer(video: Readonly<Ref<HTMLVideoElement | null>>): Player {
  const { desktop } = getPlatform()
  if (!desktop) throw new Error('usePlayer needs the desktop application')
  const bridge = desktop
  const playback = usePlaybackStore()
  const preferences = usePreferencesStore()
  const history = useHistoryStore()
  const catalog = useCatalogStore()

  const engine = createPlayerEngine({ bridge, settings: () => preferences.values })
  const { state } = engine
  engine.setVolume(preferences.values.volume)
  engine.setMuted(preferences.values.muted)
  engine.setSpeed(preferences.values.speed)

  const progress = usePlayerProgress({ state, history, onCloseRequested: bridge.window.onCloseRequested })
  const media = computed(() => playback.current?.media ?? null)

  // Synchronous: the position of the previous content is saved before anything replaces it.
  watch(() => playback.current, (current) => {
    const next = current?.media ?? null
    progress.follow(next)
    if (!current || !next) return engine.close()
    engine.open({
      kind: next.kind === 'live' ? 'live' : 'vod',
      startAt: current.position,
      resolve: () => resolveStream(catalog, next),
    })
  }, { immediate: true, flush: 'sync' })
  watch(video, (element) => { if (element) engine.attach(element) }, { immediate: true, flush: 'post' })

  const isBoosted = computed(() => preferences.values.audioBoost)
  useAudioBoost(video, isBoosted)
  const pictureInPicture = usePictureInPicture(video)

  const fullscreen = useFullscreen()
  const wasFullscreen = fullscreen.isFullscreen.value

  function setVolume(volume: number) {
    engine.setVolume(volume)
    preferences.update({ volume: state.volume, muted: state.muted })
  }

  function toggleMute() {
    engine.setMuted(!state.muted)
    preferences.update({ muted: state.muted })
  }

  function setSpeed(speed: Preferences['speed']) {
    engine.setSpeed(speed)
    preferences.update({ speed })
  }

  const isOpeningVlc = ref(false)
  async function openInVlc(): Promise<AppError | null> {
    const handedOver = playback.current
    if (!handedOver || isOpeningVlc.value) return null
    isOpeningVlc.value = true
    progress.save()
    const wasPlaying = !state.paused && state.phase !== 'failed'
    const startAt = state.kind === 'live' ? 0 : Math.floor(state.position)
    try {
      const { url } = await resolveStream(catalog, handedOver.media)
      // Many subscriptions allow one connection: ours has to be closed before VLC opens its own.
      await engine.suspend()
      await bridge.openInVlc(url, startAt)
      if (!state.started) history.recordStart(handedOver.media)
      if (playback.current === handedOver) await playback.stop()
      return null
    } catch (error) {
      if (wasPlaying && playback.current === handedOver) engine.play()
      return error instanceof AppError ? error : new AppError('unknown')
    } finally {
      isOpeningVlc.value = false
    }
  }

  onScopeDispose(() => {
    // The position first: the engine forgets it.
    progress.follow(null)
    engine.dispose()
    if (!wasFullscreen && fullscreen.isFullscreen.value) void fullscreen.set(false)
  })

  return {
    state,
    media,
    toggle: engine.toggle,
    play: engine.play,
    pause: engine.pause,
    seekTo: engine.seekTo,
    seekBy: engine.seekBy,
    selectAudioTrack: engine.selectAudioTrack,
    selectSubtitleTrack: engine.selectSubtitleTrack,
    retry: engine.retry,
    tryAnother: engine.tryAnother,
    setVolume,
    toggleMute,
    setSpeed,
    boost: { isOn: isBoosted, toggle: () => preferences.update({ audioBoost: !isBoosted.value }) },
    fullscreen,
    pictureInPicture,
    openInVlc,
    isOpeningVlc: readonly(isOpeningVlc),
    close: () => void playback.stop(),
  }
}
