import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import type { SavedMedia } from '@/contracts'
import { activeAccount } from '@/stores/account-data'
import { useCatalogStore } from '@/stores/catalog'
import { useEpgStore } from '@/stores/epg'
import { usePreferencesStore } from '@/stores/preferences'

/** Scrolling past a channel must not ask the provider for its programmes. */
const SETTLE_MS = 500

const clock = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })

/** Programmes of a channel, once its card has stayed on screen for half a second. */
export function useGuide(card: Readonly<Ref<HTMLElement | null>>, channel: () => SavedMedia) {
  const epg = useEpgStore()
  const catalog = useCatalogStore()
  const preferences = usePreferencesStore()

  /** Known at once, so that the card keeps the same layout when the answer comes. */
  const hasGuide = computed(() =>
    preferences.values.showEpg && activeAccount.value?.kind === 'xtream' && !!catalog.itemById('live', channel().id)?.epgId)

  const isSettled = ref(false)
  const answer = computed(() => (hasGuide.value && isSettled.value ? epg.nowNext(channel().id) : 'loading'))
  const programs = computed(() => (typeof answer.value === 'string' ? null : answer.value))

  const now = computed(() => {
    const program = programs.value?.now
    if (!program) return null
    // The store answers again every 30 seconds: the bar moves with it.
    const ratio = (Date.now() / 1_000 - program.startsAt) / (program.endsAt - program.startsAt)
    return { title: program.title, ratio, until: `Jusqu'à ${clock.format(program.endsAt * 1_000)}` }
  })
  const next = computed(() => {
    const program = programs.value?.next
    return program ? { title: program.title, at: clock.format(program.startsAt * 1_000) } : null
  })

  let timer: ReturnType<typeof setTimeout> | undefined
  let observer: IntersectionObserver | undefined
  onMounted(() => {
    observer = new IntersectionObserver((entries) => {
      clearTimeout(timer)
      if (entries.at(-1)?.isIntersecting) timer = setTimeout(() => { isSettled.value = true }, SETTLE_MS)
      else isSettled.value = false
    }, { threshold: 0.5 })
    if (card.value) observer.observe(card.value)
  })
  onBeforeUnmount(() => {
    clearTimeout(timer)
    observer?.disconnect()
  })

  return { hasGuide, isLoading: computed(() => answer.value === 'loading'), now, next }
}
