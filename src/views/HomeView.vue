<template>
  <div class="screen">
    <h1 class="screen-title">Accueil</h1>
  </div>
</template>

<script setup lang="ts">
// Placeholder. Shows what to resume, favourite and recent channels, latest additions and folders.
import { useScrollMemory } from '@/composables/useScrollMemory'

useScrollMemory('accueil')
</script>
