<template>
  <UiDialog v-model:open="isPlayerSetupOpen" :title="title" :description="description" size="sm">
    <template v-if="isPreparing">
      <div class="desktop-progress">
        <UiProgress size="md" :value="ratio" :label="title" />
        <p class="desktop-progress-text">
          <span>{{ Math.round(ratio * 100) }} %</span>
          <span v-if="status && status.phase === 'downloading' && status.downloadedBytes > 0">
            {{ formatDownload(status.downloadedBytes, status.totalBytes || null) }}
          </span>
        </p>
      </div>
      <ol class="desktop-steps">
        <li v-for="(step, index) in STEPS" :key="step.label" :aria-current="index === currentStep ? 'step' : undefined" :data-done="index < currentStep ? '' : undefined">
          <component :is="index < currentStep ? Check : step.icon" aria-hidden="true" />
          {{ step.label }}<span v-if="index < currentStep" class="sr-only">, terminé</span>
        </li>
      </ol>
    </template>
    <p v-else-if="hasFailed" class="desktop-error" role="alert">
      {{ status?.error ?? "Vérifiez votre connexion et l'espace libre sur le disque." }}
    </p>

    <template #footer="{ close }">
      <UiButton v-if="isPreparing" data-autofocus @click="close">Continuer en arrière-plan</UiButton>
      <template v-else-if="hasFailed">
        <UiButton @click="close">Plus tard</UiButton>
        <UiButton variant="primary" data-autofocus @click="preparePlayer()">Réessayer</UiButton>
      </template>
      <UiButton v-else variant="primary" data-autofocus @click="close">Fermer</UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import './desktop.css'
import { computed } from 'vue'
import { Check, Download, PackageOpen, Settings2 } from 'lucide-vue-next'
import { UiButton, UiDialog, UiProgress } from '@/ui'
import { isPlayerSetupOpen, isPreparing, playerSetup as status, preparePlayer } from './player-setup'
import { formatDownload } from './size'
import { setupRatio } from './setup-ratio'

const STEPS = [
  { label: 'Téléchargement', icon: Download },
  { label: 'Ouverture des fichiers', icon: PackageOpen },
  { label: 'Installation', icon: Settings2 },
]

const hasFailed = computed(() => status.value?.phase === 'error')
const ratio = computed(() => (status.value ? setupRatio(status.value) : 0))
const currentStep = computed(() => {
  const phase = status.value?.phase
  if (phase === 'installing') return 2
  return phase === 'verifying' || phase === 'extracting' ? 1 : 0
})

const title = computed(() => {
  if (isPreparing.value) return 'Préparation du lecteur'
  return hasFailed.value ? "La préparation n'a pas abouti" : 'Le lecteur est prêt'
})
const description = computed(() => {
  if (isPreparing.value) return 'Vous pouvez continuer à utiliser ZkPlayer pendant ce temps.'
  return hasFailed.value ? "Rien n'a été installé." : 'Toutes les vidéos prises en charge peuvent être lues ici.'
})
</script>
