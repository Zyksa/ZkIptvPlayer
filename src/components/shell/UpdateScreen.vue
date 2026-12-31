<template>
  <main ref="main" class="splash" tabindex="-1">
    <h1><img src="/logo.svg" alt="ZkPlayer" width="72" height="72"></h1>
    <UiState
      kind="loading"
      :title="`Mise à jour vers ZkPlayer ${update.version}`"
      message="ZkPlayer se rouvre ici dès que c'est prêt."
      :progress="update.progress ?? undefined"
    >
      <template v-if="update.canPostpone" #actions>
        <UiButton @click="postponeUpdate()">Plus tard</UiButton>
      </template>
    </UiState>
  </main>
</template>

<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'
import { UiButton, UiState } from '@/ui'
import { postponeUpdate, type CurrentUpdate } from './auto-update'

defineProps<{ update: CurrentUpdate }>()

const main = useTemplateRef('main')
onMounted(() => main.value?.focus())
</script>
