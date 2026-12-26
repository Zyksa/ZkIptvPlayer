<template>
  <main ref="main" class="splash" tabindex="-1">
    <img src="/logo.svg" alt="" width="72" height="72">
    <UiState kind="empty" title="ZkPlayer est arrêté" message="Vous pouvez fermer cet onglet. Pour revenir, relancez ZkPlayer depuis son icône.">
      <template #icon><h1 class="sr-only">ZkPlayer</h1></template>
    </UiState>
  </main>
</template>

<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { UiState } from '@/ui'

const main = useTemplateRef('main')
onMounted(() => main.value?.focus())
</script>
