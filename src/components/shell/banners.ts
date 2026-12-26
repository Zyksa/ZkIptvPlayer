// Messages under the top bar. Only the most urgent one is shown.
import { computed, onScopeDispose, shallowReactive } from 'vue'

export interface BannerAction {
  label: string
  run?: () => void
  /** Page outside the application: the action becomes a link. Web mode only: on desktop, call `openExternal` from `run`. */
  href?: string
  loading?: boolean
}
export interface Banner {
  tone: 'info' | 'warning' | 'error'
  message: string
  actions?: BannerAction[]
  onDismiss?: () => void
  /** Not shown on the connection page, where it would be about nothing, or said twice. */
  onlyInside?: boolean
}

/** Smallest first. */
export const BANNER_PRIORITY = {
  serverStopped: 0,
  playerMissing: 1,
  providerSilent: 2,
  storageFull: 3,
  update: 4,
} as const

const sources = shallowReactive(new Map<symbol, { priority: number; read: () => Banner | null }>())

/** `read` is reactive: return null when there is nothing to say. */
export function useBanner(priority: number, read: () => Banner | null): void {
  const id = Symbol('banner')
  sources.set(id, { priority, read })
  onScopeDispose(() => sources.delete(id))
}

/** From the most urgent to the least. */
export const banners = computed(() =>
  [...sources.values()].sort((a, b) => a.priority - b.priority).map(({ read }) => read()).filter((banner) => banner !== null))
