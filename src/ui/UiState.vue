<template>
  <div
    class="ui-state"
    :data-kind="kind"
    :data-compact="compact ? '' : undefined"
    :role="kind === 'loading' ? 'status' : kind === 'empty' ? undefined : 'alert'"
  >
    <slot name="icon">
      <component :is="icon" v-if="icon" class="ui-state-icon" aria-hidden="true" />
    </slot>
    <p class="ui-state-title">{{ title }}</p>
    <p v-if="message" class="ui-state-message">{{ message }}</p>
    <UiProgress v-if="kind === 'loading'" class="ui-state-progress" :label="title" :value="progress" />
    <div v-if="onRetry || $slots.actions" class="ui-state-actions">
      <UiButton v-if="onRetry" :loading="retrying" @click="onRetry">
        <template #icon><RotateCw aria-hidden="true" /></template>
        {{ retrying ? 'Nouvel essai…' : 'Réessayer' }}
      </UiButton>
      <slot name="actions" />
    </div>
    <details v-if="detail" class="ui-details">
      <summary>Détails</summary>
      <p>{{ detail }}</p>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, RotateCw, WifiOff } from 'lucide-vue-next'
import UiButton from './UiButton.vue'
import UiProgress from './UiProgress.vue'

const props = defineProps<{
  kind: 'loading' | 'empty' | 'error' | 'offline'
  /** What is happening, in one sentence: "Ce dossier est vide". */
  title: string
  /** What to do about it. */
  message?: string
  /** On one line, inside a section that remains usable. */
  compact?: boolean
  /** loading only: 0 to 1 when known. */
  progress?: number
  /** Technical text, without any address or login. Folded under "Détails". */
  detail?: string
  /** Set by `@retry`. The "Réessayer" button only exists if someone listens. */
  onRetry?: () => void
  retrying?: boolean
}>()

defineSlots<{ icon?(): unknown; actions?(): unknown }>()

const icon = computed(() => ({ loading: null, empty: null, error: CircleAlert, offline: WifiOff })[props.kind])
</script>
