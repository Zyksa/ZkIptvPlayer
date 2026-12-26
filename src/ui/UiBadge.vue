<template>
  <span class="ui-badge" :data-tone="tone"><slot /></span>
</template>

<script setup lang="ts">
withDefaults(defineProps<{
  /** mark: where you are ("Dernier épisode lu"). overlay: on a poster. */
  tone?: 'neutral' | 'mark' | 'overlay' | 'ok' | 'danger'
}>(), { tone: 'neutral' })

defineSlots<{ default(): unknown }>()
</script>
