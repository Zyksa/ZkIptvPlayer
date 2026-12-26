<template>
  <button
    type="button"
    class="ui-icon-button"
    :data-variant="variant"
    :data-size="size"
    :aria-label="label"
    :aria-pressed="pressed"
    :title="label"
  >
    <slot />
  </button>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  /** Read by screen readers and shown as a tooltip. Names the action: "Ajouter aux favoris". */
  label: string
  /** overlay: on a poster. solid: next to buttons that have a background. */
  variant?: 'quiet' | 'solid' | 'overlay'
  size?: 'md' | 'lg'
  /** Only for a button that stays on or off. Then keep the same label in both states. */
  pressed?: boolean
}>(), { variant: 'quiet', size: 'md', pressed: undefined })

defineSlots<{ default(): unknown }>()
</script>
