<template>
  <div class="setting">
    <div class="setting-text">
      <p class="setting-label">{{ label }}</p>
      <p v-if="help" class="setting-help">{{ help }}</p>
      <slot name="note" />
    </div>
    <slot />
  </div>
</template>

<script setup lang="ts">
// A setting that is not a switch or a list. Its button carries the full label as its name when its text is shorter.
defineProps<{ label: string; help?: string }>()
defineSlots<{ default?(): unknown; note?(): unknown }>()
</script>
