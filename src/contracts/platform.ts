import type { VlcCheck, VlcCommand, VlcPlayRequest, VlcPlayResponse, VlcSession } from './vlc'

export interface FetchOptions { signal?: AbortSignal }
/** What the interface asks of the local server and of the browser. */
export interface Platform {
  /** Throws AppError. No overall limit: 15 s to connect, 20 s without any data. */
  fetchBytes(url: string, options?: FetchOptions): Promise<ArrayBuffer>
  vlc: VlcRemote
}
export interface VlcRemote {
  check(): Promise<VlcCheck>
  play(request: VlcPlayRequest): Promise<VlcPlayResponse>
  status(): Promise<VlcSession | null>
  command(command: VlcCommand): Promise<VlcSession | null>
  serverInfo(): Promise<{ version: string; latestVersion: string | null; releaseUrl: string | null }>
  quitServer(): Promise<void>
}
