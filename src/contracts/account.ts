interface AccountBase { id: string; label: string; remember: boolean; createdAt: number }
export interface XtreamAccount extends AccountBase {
  kind: 'xtream'; server: string; username: string
  /** Missing after a sign-out. */
  password?: string
}
export interface M3uAccount extends AccountBase {
  kind: 'm3u'
  /** May hold credentials: missing after a sign-out. */
  url?: string
  /** Origin only, safe to display. */
  origin: string
}
export type Account = XtreamAccount | M3uAccount

export interface AccountStatus {
  status: 'active' | 'expired' | 'disabled' | 'unknown'
  /** Unix seconds; null means unlimited. */
  expiresAt: number | null
  maxConnections?: number
  activeConnections?: number
}
