<template>
  <UiDialog v-model:open="isUpdateOpen" :title="title" :description="description">
    <section v-if="lines.length > 0" aria-label="Nouveautés">
      <component :is="line.kind === 'heading' ? 'h3' : 'p'" v-for="(line, index) in lines" :key="index" class="desktop-note" :data-kind="line.kind">
        {{ line.text }}
      </component>
    </section>
    <p v-else-if="hasNotes" class="desktop-note">Le détail des changements n'est pas indiqué.</p>

    <div v-if="state.phase === 'downloading'" class="desktop-progress">
      <UiProgress size="md" :value="ratio" label="Téléchargement de la mise à jour" />
      <p class="desktop-progress-text">
        <span v-if="ratio !== null">{{ Math.round(ratio * 100) }} %</span>
        <span>{{ formatDownload(state.receivedBytes, state.totalBytes) }}</span>
      </p>
    </div>
    <UiProgress v-else-if="state.phase === 'installing'" class="desktop-progress" size="md" label="Installation de la mise à jour" />
    <p v-else-if="state.phase === 'failed'" class="desktop-error" role="alert">{{ failure }}</p>
    <p v-else-if="willClose" class="desktop-warning">
      <TriangleAlert aria-hidden="true" />
      <span>ZkPlayer va se fermer, puis se rouvrir. Une lecture en cours s'arrête, et sa position est gardée.</span>
    </p>

    <template #footer="{ close }">
      <UiButton v-if="state.phase === 'downloading'" data-autofocus @click="close">Continuer en arrière-plan</UiButton>
      <UiButton v-else-if="!action" data-autofocus @click="close">Fermer</UiButton>
      <template v-else>
        <UiButton @click="close">Plus tard</UiButton>
        <UiButton variant="primary" data-autofocus @click="action.run">{{ action.label }}</UiButton>
      </template>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import './desktop.css'
import { computed } from 'vue'
import { TriangleAlert } from 'lucide-vue-next'
import type { AppUpdater } from '@/platform'
import { UiButton, UiDialog, UiProgress } from '@/ui'
import { readReleaseNotes } from './release-notes'
import { formatDownload } from './size'
import { installUpdate, isUpdateOpen, restartUpdated, retryUpdate } from './updates'

const props = defineProps<{ updater: AppUpdater }>()

const state = computed(() => props.updater.state.value)
const update = computed(() => ('update' in state.value ? state.value.update : null))
const hasNotes = computed(() => state.value.phase === 'available' || state.value.phase === 'downloading')
const lines = computed(() => (hasNotes.value && update.value ? readReleaseNotes(update.value.notes) : []))
const willClose = computed(() => state.value.phase === 'downloaded' || state.value.phase === 'installed')
const ratio = computed(() => {
  if (state.value.phase !== 'downloading') return null
  const { receivedBytes, totalBytes } = state.value
  return totalBytes ? Math.min(1, receivedBytes / totalBytes) : null
})

const title = computed(() => {
  switch (state.value.phase) {
    case 'available': return `ZkPlayer ${update.value?.version} est disponible`
    case 'downloading': return `Téléchargement de ZkPlayer ${update.value?.version}`
    case 'downloaded': return `ZkPlayer ${update.value?.version} est prêt à être installé`
    case 'installing': return `Installation de ZkPlayer ${update.value?.version}`
    case 'installed': return `ZkPlayer ${update.value?.version} est installé`
    case 'failed': return "La mise à jour n'a pas abouti"
    case 'checking': return "Recherche d'une mise à jour…"
    default: return 'Vous avez la dernière version'
  }
})
const description = computed(() => {
  switch (state.value.phase) {
    case 'available': return `Vous utilisez la version ${__APP_VERSION__}.`
    case 'installing': return "ZkPlayer va se fermer d'un instant à l'autre."
    case 'installed': return "Redémarrez ZkPlayer pour l'utiliser."
    default: return undefined
  }
})

const FAILURES = {
  check: 'La recherche a échoué. Vérifiez votre connexion, puis réessayez.',
  download: 'Le téléchargement a échoué. Vérifiez votre connexion, puis réessayez.',
  install: "L'installation n'a pas démarré. Votre version actuelle fonctionne toujours.",
  restart: "ZkPlayer n'a pas pu redémarrer. Fermez-le et rouvrez-le vous-même.",
} as const
const failure = computed(() => (state.value.phase === 'failed' ? FAILURES[state.value.step] : ''))

const action = computed(() => {
  const { updater } = props
  switch (state.value.phase) {
    case 'available': return { label: 'Télécharger', run: () => { void updater.download() } }
    case 'downloaded': return { label: 'Redémarrer', run: () => { void installUpdate(updater) } }
    case 'installed': return { label: 'Redémarrer', run: () => { void restartUpdated(updater) } }
    case 'failed': return { label: 'Réessayer', run: () => { void retryUpdate(updater) } }
    default: return null
  }
})
</script>
