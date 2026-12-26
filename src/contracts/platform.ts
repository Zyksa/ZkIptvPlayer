import type { DesktopStream, DesktopStreamRequest, DesktopStreamStatus, FfmpegStatus } from './desktop'
import type { VlcCheck, VlcCommand, VlcPlayRequest, VlcPlayResponse, VlcSession } from './vlc'

export interface FetchOptions { signal?: AbortSignal; onProgress?: (receivedBytes: number) => void }
export interface Platform {
  mode: 'web' | 'desktop'
  capabilities: { inAppPlayer: boolean; vlcRemote: boolean; windowControls: boolean; ffmpeg: boolean; selfUpdate: boolean }
  /** Lève AppError. Aucun délai total : 15 s pour se connecter, 20 s sans donnée. */
  fetchBytes(url: string, options?: FetchOptions): Promise<ArrayBuffer>
  openExternal(url: string): Promise<void>
  vlc: VlcRemote | null
  desktop: DesktopBridge | null
}
export interface VlcRemote {
  check(): Promise<VlcCheck>
  play(request: VlcPlayRequest): Promise<VlcPlayResponse>
  status(): Promise<VlcSession | null>
  command(command: VlcCommand): Promise<VlcSession | null>
  serverInfo(): Promise<{ version: string; latestVersion: string | null; releaseUrl: string | null }>
  quitServer(): Promise<void>
}
export interface DesktopBridge {
  openStream(request: DesktopStreamRequest): Promise<DesktopStream>
  streamStatus(sessionId: string): Promise<DesktopStreamStatus>
  closeStream(sessionId: string): Promise<void>
  openInVlc(url: string, startAt: number): Promise<void>
  ffmpegStatus(): Promise<FfmpegStatus>
  ensureFfmpeg(): Promise<void>
  window: {
    minimize(): Promise<void>; toggleMaximize(): Promise<void>; close(): Promise<void>
    setFullscreen(value: boolean): Promise<void>; isFullscreen(): Promise<boolean>
    onCloseRequested(handler: () => void): Promise<() => void>
    onResized(handler: () => void): Promise<() => void>
  }
}
