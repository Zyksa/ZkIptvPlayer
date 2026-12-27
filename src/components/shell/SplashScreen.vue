<template>
  <main class="splash" tabindex="-1">
    <h1><img src="/logo.svg" alt="ZkPlayer" width="72" height="72"></h1>
    <UiState kind="loading" title="Restauration de votre session" :message="isSlow ? 'Le serveur met du temps à répondre.' : undefined">
      <template v-if="isSlow" #actions>
        <UiButton @click="session.cancel()">Annuler</UiButton>
      </template>
    </UiState>
  </main>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiState } from '@/ui'

const SLOW_MS = 8_000

const session = useSessionStore()
const isSlow = ref(false)
const timer = setTimeout(() => { isSlow.value = true }, SLOW_MS)
onBeforeUnmount(() => clearTimeout(timer))
</script>
