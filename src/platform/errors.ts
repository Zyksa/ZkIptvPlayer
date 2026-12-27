import { AppError, type AppErrorCode } from '@/contracts'

const ANSWERED_CODES: readonly AppErrorCode[] = [
  'invalid_url', 'unreachable', 'timeout', 'cancelled', 'http', 'too_large', 'vlc_not_found', 'vlc_failed',
]

/** Reads `{ code, status }`, the answer of the local server to what fails. */
export function readError(value: unknown): AppError {
  const { code, status } = (typeof value === 'object' && value !== null ? value : {}) as { code?: unknown; status?: unknown }
  const known = ANSWERED_CODES.find((candidate) => candidate === code) ?? 'unknown'
  return new AppError(known, undefined, typeof status === 'number' ? status : undefined)
}
