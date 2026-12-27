import type { Platform } from '@/contracts'
import { createWebPlatform } from './web'

let platform: Platform | null = null

export function getPlatform(): Platform {
  platform ??= createWebPlatform()
  return platform
}
