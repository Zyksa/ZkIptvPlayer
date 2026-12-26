import { onScopeDispose, watch, type Ref } from 'vue'

/** +6 dB. */
const GAIN = 2
/**
 * The compressor of browsers raises everything it lets through, by an amount the Web Audio
 * specification derives from its settings. Taken off, so that a quiet sound gains 6 dB and no more.
 */
const THRESHOLD_DB = -2
const RATIO = 20
const MAKEUP_DB = 0.6 * -(THRESHOLD_DB - THRESHOLD_DB / RATIO)

/** Connects the amplifier: loud passages are held below saturation. */
export function connectBoost(context: BaseAudioContext, source: AudioNode, output: AudioNode): void {
  const gain = context.createGain()
  gain.gain.value = GAIN * 10 ** (-MAKEUP_DB / 20)
  const limiter = context.createDynamicsCompressor()
  limiter.threshold.value = THRESHOLD_DB
  limiter.knee.value = 0
  limiter.ratio.value = RATIO
  limiter.attack.value = 0.002
  limiter.release.value = 0.2
  source.connect(gain).connect(limiter).connect(output)
}

/**
 * Amplifies the sound of the video while `enabled`. Nothing is created until it is first used,
 * because taking the sound out of a video element can never be undone.
 */
export function useAudioBoost(video: Readonly<Ref<HTMLVideoElement | null>>, enabled: Readonly<Ref<boolean>>): void {
  let context: AudioContext | null = null
  let source: MediaElementAudioSourceNode | null = null
  let connected: HTMLVideoElement | null = null

  function route() {
    const element = video.value
    // In a context that does not run, the video would play without any sound.
    if (!element || !context || context.state !== 'running') return
    if (connected !== element) {
      if (!enabled.value) return
      source?.disconnect()
      source = context.createMediaElementSource(element)
      connected = element
    }
    if (!source) return
    source.disconnect()
    if (enabled.value) connectBoost(context, source, context.destination)
    else source.connect(context.destination)
  }

  /** Browsers only start it after a click or a key: tried again each time playback starts. */
  function wake() {
    if (!enabled.value && !source) return
    if (!context) {
      try {
        context = new AudioContext()
      } catch {
        return
      }
      context.addEventListener('statechange', route)
    }
    if (context.state !== 'running') void context.resume().catch(() => {})
  }

  watch([video, enabled], ([element], _previous, onCleanup) => {
    wake()
    route()
    if (!element) return
    element.addEventListener('playing', wake)
    onCleanup(() => element.removeEventListener('playing', wake))
  }, { immediate: true, flush: 'post' })

  onScopeDispose(() => { void context?.close().catch(() => {}) })
}
