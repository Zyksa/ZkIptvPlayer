import { computed, readonly, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { SectionKind } from '@/contracts'
import { SECTION_ROUTES } from '@/router/links'
import { useCatalogStore } from '@/stores/catalog'
import { useSessionStore } from '@/stores/session'
import { useToast } from '@/ui'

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

  /** Resolves to the sections that could not be updated, or to null when the provider did not answer at all. */
  async function update(): Promise<SectionKind[] | null> {
    if (isAsked.value) return null
    isAsked.value = true
    try {
      await session.retry()
    } finally {
      isAsked.value = false
    }
    return session.phase === 'ready' && session.error === null ? KINDS.filter((kind) => catalog.sections[kind].error) : null
  }

  return { isUpdating, isAsked: readonly(isAsked), updatedAt, update }
}

/** The same, for a button that is not next to a list: says how it went. */
export function useAnnouncedUpdate(): () => Promise<void> {
  const router = useRouter()
  const toast = useToast()
  const { update } = useCatalogUpdate()
  return async () => {
    const failed = await update()
    // The banner of the shell, or the settings, already say that the provider does not answer.
    if (!failed) return
    if (failed.length === 0) return void toast.show({ message: 'Catalogue actualisé' })
    // A list that was not updated says so itself, with its date.
    if (failed.some((kind) => router.currentRoute.value.name === SECTION_ROUTES[kind])) return
    toast.show({ message: "Une partie du catalogue n'a pas pu être actualisée.", tone: 'error' })
  }
}
