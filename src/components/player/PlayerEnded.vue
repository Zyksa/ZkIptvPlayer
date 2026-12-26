<template>
  <section class="player-next" aria-labelledby="player-next-title">
    <PlayerArt :media="next" />
    <div class="player-next-text">
      <h2 id="player-next-title" class="player-next-title">
        {{ remaining === null ? 'Épisode terminé' : 'Épisode suivant' }}
      </h2>
      <p class="player-card-note">{{ nextName }}</p>
      <!-- Read out once, not every second. -->
      <p v-if="remaining !== null" class="sr-only" role="status">Lecture dans {{ SECONDS }} secondes</p>
      <p v-if="remaining !== null" class="player-card-step" aria-hidden="true">Lecture dans {{ remaining }} s</p>
      <div class="player-card-actions">
        <UiButton ref="play" variant="primary" :loading="isOpening" @click="emit('play')">
          <template #icon><Play fill="currentColor" aria-hidden="true" /></template>
          {{ isOpening ? 'Ouverture…' : remaining === null ? "Lire l'épisode suivant" : 'Lire maintenant' }}
        </UiButton>
        <UiButton v-if="remaining !== null" @click="cancel">Annuler</UiButton>
        <template v-else>
          <UiButton @click="emit('replay')">Revoir l'épisode</UiButton>
          <UiButton @click="emit('leave')">Retour à la série</UiButton>
        </template>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
// End of an episode that has a next one.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef } from 'vue'
import { Play } from 'lucide-vue-next'
import type { SavedMedia } from '@/contracts'
import { describe } from '@/components/media/describe'
import { UiButton } from '@/ui'
import PlayerArt from './PlayerArt.vue'

const SECONDS = 5

const props = defineProps<{
  next: SavedMedia
  /** Starts the next one after a countdown. Otherwise only offers it. */
  auto: boolean
  isOpening: boolean
}>()
const emit = defineEmits<{ play: []; replay: []; leave: [] }>()

const nextName = computed(() => {
  const { title, episode, episodeTitle } = describe(props.next)
  return [episode ?? title, episodeTitle].filter(Boolean).join(', ')
})

const button = useTemplateRef<InstanceType<typeof UiButton>>('play')
const focusPlay = () => (button.value?.$el as HTMLElement | undefined)?.focus()

const remaining = ref<number | null>(props.auto ? SECONDS : null)
const timer = props.auto ? setInterval(tick, 1_000) : undefined
onBeforeUnmount(() => clearInterval(timer))
onMounted(focusPlay)

function tick() {
  if (remaining.value === null) return
  remaining.value -= 1
  if (remaining.value > 0) return
  clearInterval(timer)
  emit('play')
}

/** false: nothing was going to start. */
function cancel(): boolean {
  if (remaining.value === null) return false
  clearInterval(timer)
  remaining.value = null
  // The button that was pressed is gone.
  void nextTick(focusPlay)
  return true
}
defineExpose({ cancel })
</script>
