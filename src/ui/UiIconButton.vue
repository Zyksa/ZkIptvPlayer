<template>
  <button
    type="button"
    v-bind="{ ...$attrs, ...(disabled ? OFF : {}) }"
    class="ui-icon-button"
    :data-variant="variant"
    :data-size="size"
    :aria-label="label"
    :aria-pressed="pressed"
    :title="($attrs.title as string | undefined) ?? label"
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
import { OFF } from './off'

defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{
  /** Read by screen readers and shown as a tooltip, unless there is a `title`. Names the action: "Ajouter aux favoris". */
  label: string
  /** overlay: on a poster. solid: next to buttons that have a background. */
  variant?: 'quiet' | 'solid' | 'overlay'
  size?: 'md' | 'lg'
  /** Only for a button that stays on or off. Then keep the same label in both states. */
  pressed?: boolean
  disabled?: boolean
}>(), { variant: 'quiet', size: 'md', pressed: undefined })

defineSlots<{ default(): unknown }>()
</script>
