import { defineStore } from 'pinia'
import { ref, shallowReactive, watch } from 'vue'
import type { EpgProgram, EpgStore } from '@/contracts'
import { getPlatform } from '@/platform'
import { serverReturns } from '@/platform/server-return'
import { createLimiter } from '@/provider/limiter'
import { fetchShortEpg } from '@/provider/xtream'
import { catalogSources, useCatalogStore } from './catalog'

const MEMORY_MS = 5 * 60_000
const CLOCK_MS = 30_000
const MAX_REQUESTS = 2
const MAX_FAILURES = 3

/** `programs` is null when the provider did not answer. */
interface Entry { programs: EpgProgram[] | null; fetchedAt: number }

export const useEpgStore = defineStore('epg', () => {
  const catalog = useCatalogStore()
  const entries = shallowReactive(new Map<string, Entry>())
  /** Moves "now" and "next" forward while the page stays open. */
  const clock = ref(Date.now())
  const isUnavailable = ref(false)

  const requested = new Set<string>()
  let failures = 0
  let session = new AbortController()
  let limit = createLimiter(MAX_REQUESTS, { newestFirst: true })
  let timer: ReturnType<typeof setInterval> | undefined

  function reset() {
    session.abort()
    session = new AbortController()
    limit = createLimiter(MAX_REQUESTS, { newestFirst: true })
    clearInterval(timer)
    timer = undefined
    entries.clear()
    requested.clear()
    failures = 0
    isUnavailable.value = false
  }
  watch(() => catalog.account, reset, { flush: 'sync' })

  /** The provider, or ZkPlayer, answers again: so may the guide. */
  function tryAgain() {
    failures = 0
    isUnavailable.value = false
    for (const [channelId, { programs }] of entries) if (!programs) entries.delete(channelId)
  }
  watch([() => catalog.sections.live.data, serverReturns], tryAgain)

  async function load(channelId: string) {
    const { signal } = session
    const { account } = catalog
    if (account?.kind !== 'xtream' || requested.has(channelId)) return
    requested.add(channelId)
    const programs = await limit(async () => {
      // The answer may no longer be wanted by the time a slot is free.
      if (signal.aborted || isUnavailable.value || !catalogSources().showEpg()) return undefined
      try {
        const answer = await fetchShortEpg(getPlatform().fetchBytes, account, channelId, signal)
        failures = 0
        return answer
      } catch {
        // Counted before the slot is free, so that the next request already knows.
        if (!signal.aborted && ++failures >= MAX_FAILURES) isUnavailable.value = true
        return null
      }
    })
    if (signal.aborted) return
    requested.delete(channelId)
    if (programs !== undefined) entries.set(channelId, { programs, fetchedAt: Date.now() })
  }

  const nowNext: EpgStore['nowNext'] = (channelId) => {
    if (catalog.account?.kind !== 'xtream' || !catalogSources().showEpg() || isUnavailable.value) return 'unavailable'
    timer ??= setInterval(() => { clock.value = Date.now() }, CLOCK_MS)

    // Without a guide id, the provider has nothing to look up.
    const channel = catalog.itemById('live', channelId)
    if (channel && !channel.epgId) return { now: null, next: null }

    const entry = entries.get(channelId)
    // Read for the reactivity: the comparison itself wants the exact time, and a clock set back makes it negative.
    const now = Math.max(clock.value, Date.now())
    if (!entry || Math.abs(now - entry.fetchedAt) > MEMORY_MS) void load(channelId)
    if (!entry) return 'loading'
    if (!entry.programs) return 'unavailable'
    const seconds = now / 1_000
    return {
      now: entry.programs.find(({ startsAt, endsAt }) => startsAt <= seconds && seconds < endsAt) ?? null,
      next: entry.programs.find(({ startsAt }) => startsAt > seconds) ?? null,
    }
  }

  return { nowNext }
})
