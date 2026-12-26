<template>
  <section :id="`reglages-${id}`" class="settings-section" :aria-labelledby="`reglages-${id}-title`">
    <h2 :id="`reglages-${id}-title`" tabindex="-1">{{ title }}</h2>
    <div class="settings-rows"><slot /></div>
  </section>
</template>

<script setup lang="ts">
defineProps<{ id: string; title: string }>()
defineSlots<{ default(): unknown }>()
</script>
