import type { Platform } from '@/contracts'
import { createDesktopPlatform } from './desktop'
import { createAppUpdater, type AppUpdater } from './desktop/updates'
import { createWebPlatform } from './web'

export type { AppUpdater, UpdateInfo, UpdateState } from './desktop/updates'

const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

let platform: Platform | null = null
let updater: AppUpdater | null = null

export function getPlatform(): Platform {
  platform ??= isTauri() ? createDesktopPlatform() : createWebPlatform()
  return platform
}

/** Updates of the desktop application. Null in web mode, where `vlc.serverInfo()` gives the latest version. */
export function getUpdater(): AppUpdater | null {
  if (!getPlatform().capabilities.selfUpdate) return null
  updater ??= createAppUpdater()
  return updater
}
