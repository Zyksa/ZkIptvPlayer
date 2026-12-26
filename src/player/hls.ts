import type { ErrorData } from 'hls.js'
import type { FailureCode, PlayerTrack } from './types'

export interface HlsOptions {
  url: string
  /** Seconds; -1 for the live edge of a channel. */
  startAt: number
  bufferSec: number
  /** A definitive failure, or one time too many. */
  onFailure(code: FailureCode): void
  /** The video element was emptied to recover: it has to be started again. */
  onRecovered(): void
  onAudioTracks(tracks: PlayerTrack[], selected: number | null): void
  onSubtitleTracks(tracks: PlayerTrack[], selected: number | null): void
}

export interface HlsLink {
  /** For an error of the video element, which hls.js does not report by itself. */
  recoverMedia(): void
  setAudioTrack(id: number): void
  setSubtitleTrack(id: number | null): void
  destroy(): void
}

const MAX_RECOVERIES = 2
/** Nothing is known about the stream yet, so `startLoad()` would do nothing at all. */
const DEFINITIVE = new Map<string, FailureCode>([
  ['manifestLoadError', 'network'],
  ['manifestLoadTimeOut', 'timeout'],
  ['manifestParsingError', 'unsupported'],
  ['manifestIncompatibleCodecsError', 'unsupported'],
])

interface HlsTrack { name: string; lang?: string; audioCodec?: string }

function toTrack({ name, lang, audioCodec }: HlsTrack, id: number): PlayerTrack {
  return { id, ...(name ? { title: name } : {}), ...(lang ? { language: lang } : {}), ...(audioCodec ? { codec: audioCodec } : {}) }
}

const toSelection = (index: number) => (index >= 0 ? index : null)

/** null when hls.js cannot run here: the video element may then read the playlist itself. */
export async function attachHls(video: HTMLVideoElement, options: HlsOptions, isWanted: () => boolean): Promise<HlsLink | null> {
  const { default: Hls } = await import('hls.js')
  if (!Hls.isSupported() || !isWanted()) return null

  const hls = new Hls({
    startPosition: options.startAt,
    maxBufferLength: options.bufferSec,
    backBufferLength: 90,
  })
  let recoveries = 0

  function recover(run: () => void, code: FailureCode) {
    recoveries += 1
    if (recoveries > MAX_RECOVERIES) return options.onFailure(code)
    run()
  }
  function recoverMedia() {
    recover(() => {
      hls.recoverMediaError()
      options.onRecovered()
    }, 'decode')
  }

  hls.on(Hls.Events.ERROR, (_event, { fatal, type, details }: ErrorData) => {
    if (!fatal) return
    const definitive = DEFINITIVE.get(details)
    if (definitive) return options.onFailure(definitive)
    if (type === Hls.ErrorTypes.NETWORK_ERROR) return recover(() => hls.startLoad(), 'network')
    if (type === Hls.ErrorTypes.MEDIA_ERROR) return recoverMedia()
    options.onFailure('unsupported')
  })

  // These lists are still empty when the playlist has just been parsed.
  const readAudio = () => options.onAudioTracks(hls.audioTracks.map(toTrack), toSelection(hls.audioTrack))
  const readSubtitles = () => options.onSubtitleTracks(hls.subtitleTracks.map(toTrack), toSelection(hls.subtitleTrack))
  hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, readAudio)
  hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, readAudio)
  hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, readSubtitles)
  hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, readSubtitles)

  hls.loadSource(options.url)
  hls.attachMedia(video)

  return {
    recoverMedia,
    setAudioTrack: (id) => { hls.audioTrack = id },
    setSubtitleTrack: (id) => { hls.subtitleTrack = id ?? -1 },
    destroy: () => hls.destroy(),
  }
}
