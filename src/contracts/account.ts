interface AccountBase { id: string; label: string; remember: boolean; createdAt: number }
export interface XtreamAccount extends AccountBase {
  kind: 'xtream'; server: string; username: string
  /** Absent après une déconnexion. */
  password?: string
}
export interface M3uAccount extends AccountBase {
  kind: 'm3u'
  /** Peut contenir des identifiants : absente après une déconnexion. */
  url?: string
  /** Origine seule, affichable. */
  origin: string
}
export type Account = XtreamAccount | M3uAccount

export interface AccountStatus {
  status: 'active' | 'expired' | 'disabled' | 'unknown'
  /** Secondes Unix ; null = illimité. */
  expiresAt: number | null
  maxConnections?: number
  activeConnections?: number
}
