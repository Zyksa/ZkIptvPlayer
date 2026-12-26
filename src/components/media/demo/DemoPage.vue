<template>
  <div class="media-demo-list grid justify-items-start gap-4">
    <h1 class="text-title font-bold">Fiche {{ $route.params.id }}</h1>
    <UiButton @click="$router.back()">Retour</UiButton>
  </div>
</template>

<script setup lang="ts">
import { useScrollMemory } from '@/composables/useScrollMemory'
import { UiButton } from '@/ui'

useScrollMemory('fiche')
</script>
