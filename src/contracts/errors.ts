export type AppErrorCode =
  | 'invalid_url' | 'unreachable' | 'timeout' | 'cancelled' | 'http'
  | 'bad_credentials' | 'expired' | 'disabled' | 'not_iptv' | 'empty_playlist' | 'too_large'
  | 'server_stopped' | 'vlc_not_found' | 'vlc_failed' | 'not_in_playlist'
  | 'storage_full' | 'unknown'

/** `detail` is technical, without any address or credential, and only shows under « Détails ». */
export class AppError extends Error {
  constructor(public code: AppErrorCode, public detail?: string, public status?: number) { super(code) }
}
