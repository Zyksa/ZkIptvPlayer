import type { VlcCheck, VlcCommand, VlcPlayRequest, VlcPlayResponse, VlcSession } from './vlc'

export interface FetchOptions { signal?: AbortSignal }
/** What the interface asks of the local server and of the browser. */
export interface Platform {
  /** Throws AppError. No overall limit: 15 s to connect, 20 s without any data. */
  fetchBytes(url: string, options?: FetchOptions): Promise<ArrayBuffer>
  vlc: VlcRemote
}
export interface ServerInfo {
  version: string
  latestVersion: string | null
  releaseUrl: string | null
  /** This copy can install the latest version by itself. */
  canUpdate: boolean
}
export interface UpdateStatus {
  /** Of the server that answers: it changes once the update is done. */
  version: string
  phase: 'idle' | 'downloading' | 'installing' | 'failed'
  /** Of the download, from 0 to 1. null when unknown. */
  progress: number | null
}
export interface VlcRemote {
  check(): Promise<VlcCheck>
  play(request: VlcPlayRequest): Promise<VlcPlayResponse>
  status(): Promise<VlcSession | null>
  command(command: VlcCommand): Promise<VlcSession | null>
  serverInfo(): Promise<ServerInfo>
  /** Downloads the latest version, then replaces the local server, which stops answering for a few seconds. */
  startUpdate(): Promise<UpdateStatus>
  updateStatus(): Promise<UpdateStatus>
  /** Only possible during the download. */
  cancelUpdate(): Promise<UpdateStatus>
  quitServer(): Promise<void>
}
