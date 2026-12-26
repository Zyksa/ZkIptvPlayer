import type { FfmpegStatus } from '@/contracts'

/** Share of the whole preparation, from 0 to 1. The download is most of it. */
export function setupRatio({ phase, downloadedBytes, totalBytes }: FfmpegStatus): number {
  switch (phase) {
    case 'downloading': return totalBytes > 0 ? 0.02 + 0.84 * Math.min(1, downloadedBytes / totalBytes) : 0.02
    case 'verifying': return 0.87
    case 'extracting': return 0.9
    case 'installing': return 0.97
    case 'done': return 1
    default: return 0
  }
}
