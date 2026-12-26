<template>
  <UiMenu v-if="session.account" class="account-menu" label="Compte" :align="compact ? 'end' : 'start'" :items="items" @select="choose">
    <template #trigger="{ props: trigger }">
      <button v-bind="trigger" type="button" class="account-trigger" :data-compact="compact ? '' : undefined" :title="`Compte ${name}`">
        <span class="account-initials" aria-hidden="true">{{ initials }}</span>
        <span class="account-text">
          <span class="account-name">{{ name }}</span>
          <span class="account-state">{{ isUpdating ? 'Actualisation…' : state }}</span>
        </span>
      </button>
    </template>
    <template #header>
      <p class="font-semibold [overflow-wrap:anywhere]">{{ name }}</p>
      <p class="text-caption text-muted">{{ state }}</p>
    </template>
  </UiMenu>

  <UiDialog
    v-model:open="isQuitting"
    alert
    size="sm"
    title="Quitter pendant la lecture ?"
    description="La vidéo continue dans VLC, mais ZkPlayer ne retiendra plus où vous en êtes."
  >
    <template #footer="{ close }">
      <UiButton data-autofocus @click="close">Annuler</UiButton>
      <UiButton variant="primary" @click="quit">Quitter ZkPlayer</UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { LogOut, Power, RotateCw, Settings, Users } from 'lucide-vue-next'
import { getPlatform } from '@/platform'
import { usePlaybackStore } from '@/stores/playback'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiDialog, UiMenu, useToast, type MenuItem } from '@/ui'
import { accountInitials, accountName, describeSubscription } from './account-text'
import { formatMoment, useCatalogUpdate } from './catalog-update'
import { quitServer } from './local-server'
import { askSignOut } from './sign-out'

defineProps<{
  /** Initials only, in the top bar of a narrow window. */
  compact?: boolean
}>()

const router = useRouter()
const session = useSessionStore()
const playback = usePlaybackStore()
const toast = useToast()
const { isUpdating, updatedAt, update } = useCatalogUpdate()

const name = computed(() => (session.account ? accountName(session.account) : ''))
const initials = computed(() => accountInitials(name.value))
const state = computed(() => (session.account ? describeSubscription(session.account, session.status) : ''))

const items = computed<MenuItem[]>(() => [
  {
    id: 'update',
    label: isUpdating.value ? 'Actualisation en cours…' : 'Actualiser le catalogue',
    hint: updatedAt.value === null ? undefined : `Dernière actualisation : ${formatMoment(updatedAt.value)}`,
    icon: RotateCw,
    disabled: isUpdating.value,
  },
  { id: 'switch', label: 'Changer de compte', icon: Users },
  { id: 'settings', label: 'Réglages', icon: Settings },
  { id: 'sign-out', label: 'Se déconnecter', icon: LogOut, separated: true },
  ...(getPlatform().vlc ? [{ id: 'quit', label: 'Quitter ZkPlayer', icon: Power }] : []),
])

function choose(id: string) {
  if (id === 'update') void updateCatalog()
  else if (id === 'switch') void router.push({ name: 'connect' })
  else if (id === 'settings') void router.push({ name: 'settings' })
  else if (id === 'sign-out') askSignOut()
  else if (playback.current && ['opening', 'playing', 'paused'].includes(playback.current.phase)) isQuitting.value = true
  else void quit()
}

async function updateCatalog() {
  // A failure shows a banner, with the date of the catalog still on screen.
  if (await update()) toast.show({ message: 'Catalogue actualisé' })
}

const isQuitting = ref(false)

async function quit() {
  isQuitting.value = false
  try {
    await playback.syncVlc()
    await quitServer()
  } catch {
    toast.show({ message: "ZkPlayer n'a pas pu s'arrêter. Fermez sa fenêtre pour le quitter.", tone: 'error' })
  }
}
</script>
