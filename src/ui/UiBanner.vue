<template>
  <div class="ui-banner" :data-tone="tone" :role="tone === 'error' ? 'alert' : 'status'">
    <component :is="icon" class="ui-banner-icon" aria-hidden="true" />
    <p class="ui-banner-message"><slot /></p>
    <div v-if="$slots.actions || dismissible" class="ui-banner-actions">
      <slot name="actions" />
      <UiIconButton v-if="dismissible" label="Masquer ce message" @click="emit('dismiss')"><X aria-hidden="true" /></UiIconButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { CircleAlert, Info, TriangleAlert, X } from 'lucide-vue-next'
import UiIconButton from './UiIconButton.vue'

const props = withDefaults(defineProps<{
  /** error: something no longer works. warning: works, with a limit. info: good to know. */
  tone?: 'info' | 'warning' | 'error'
  dismissible?: boolean
}>(), { tone: 'info' })

const emit = defineEmits<{ dismiss: [] }>()
defineSlots<{ default(): unknown; actions?(): unknown }>()

const icon = computed(() => ({ info: Info, warning: TriangleAlert, error: CircleAlert })[props.tone])
</script>
