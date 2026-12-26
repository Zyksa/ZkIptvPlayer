import { computed, readonly, ref } from 'vue'
import type { SectionKind } from '@/contracts'
import { useCatalogStore } from '@/stores/catalog'
import { useSessionStore } from '@/stores/session'

const KINDS: readonly SectionKind[] = ['live', 'movie', 'series']
const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** "26 déc., 18:40", never cut at the end of a line. */
export const formatMoment = (time: number) => dateFormat.format(time).replace(/ /g, '\u00a0')

const isAsked = ref(false)

/** State of the catalog on screen, and the one way to update it by hand. */
export function useCatalogUpdate() {
  const catalog = useCatalogStore()
  const session = useSessionStore()

  const states = computed(() => KINDS.map((kind) => catalog.sections[kind]))
  const isUpdating = computed(() => isAsked.value || states.value.some(({ status, refreshing }) => status === 'loading' || refreshing))
  /** Of the oldest section, in milliseconds. null while nothing is known. */
  const updatedAt = computed(() => {
    const dates = states.value.flatMap(({ data }) => (data ? [data.fetchedAt] : []))
    return dates.length > 0 ? Math.min(...dates) : null
  })

  /** Resolves to true when the provider answered. */
  async function update(): Promise<boolean> {
    if (isAsked.value) return false
    isAsked.value = true
    try {
      await session.retry()
    } finally {
      isAsked.value = false
    }
    return session.phase === 'ready' && session.error === null
  }

  return { isUpdating, isAsked: readonly(isAsked), updatedAt, update }
}
