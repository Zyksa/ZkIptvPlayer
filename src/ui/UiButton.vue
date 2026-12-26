<template>
  <component
    :is="tag"
    v-bind="{ ...$attrs, ...target }"
    class="ui-button"
    :data-variant="variant"
    :data-size="size"
    :aria-busy="loading || undefined"
    :aria-disabled="loading || undefined"
  >
    <span v-if="loading" class="ui-spinner" aria-hidden="true" />
    <slot v-else name="icon" />
    <span><slot /></span>
  </component>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, type RouteLocationRaw } from 'vue-router'

defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  /** primary: the one main action of the screen. quiet: secondary, no background. danger: deletes. */
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
  size?: 'md' | 'lg'
  type?: 'button' | 'submit'
  /** Keeps the focus and the place of the button, but ignores clicks. Change the text too: "Connexion…". */
  loading?: boolean
  disabled?: boolean
  /** Internal address: the button becomes a link. */
  to?: RouteLocationRaw
}>(), { variant: 'secondary', size: 'md', type: 'button' })

defineSlots<{ default(): unknown; icon?(): unknown }>()

const tag = computed(() => (props.to ? RouterLink : 'button'))
const target = computed(() => ({
  ...(props.to ? { to: props.to } : { type: props.type, disabled: props.disabled }),
  // Takes the place of the caller's listener.
  ...(props.loading ? { onClick: ignore } : {}),
}))

function ignore(event: Event) {
  event.preventDefault()
  event.stopPropagation()
}
</script>
