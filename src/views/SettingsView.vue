<template>
  <div class="screen">
    <h1 class="screen-title">Réglages</h1>
    <UiState
      v-if="session.phase === 'connecting'"
      kind="loading"
      :title="`Ouverture du compte ${session.account ? accountName(session.account) : ''}`"
      message="Votre serveur peut mettre quelques secondes à répondre."
    >
      <template #actions><UiButton @click="session.cancel()">Annuler</UiButton></template>
    </UiState>
    <div v-else-if="session.account" class="settings">
      <SettingsNav :sections="sections" />
      <div class="min-w-0">
        <AccountSection :account="session.account" @open="openAccount" />
        <PlaybackSection />
        <DisplaySection :has-guide="session.account.kind === 'xtream'" />
        <DataSection />
        <UpdateSection />
        <DiagnosticSection :account="session.account" />
        <QuitSection v-if="canQuit" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import '@/components/settings/settings.css'
import { useRouter } from 'vue-router'
import type { Account } from '@/contracts'
import AccountSection from '@/components/settings/AccountSection.vue'
import DataSection from '@/components/settings/DataSection.vue'
import DiagnosticSection from '@/components/settings/DiagnosticSection.vue'
import DisplaySection from '@/components/settings/DisplaySection.vue'
import PlaybackSection from '@/components/settings/PlaybackSection.vue'
import QuitSection from '@/components/settings/QuitSection.vue'
import SettingsNav from '@/components/settings/SettingsNav.vue'
import UpdateSection from '@/components/settings/UpdateSection.vue'
import { accountName } from '@/components/shell/account-text'
import { useScrollMemory } from '@/composables/useScrollMemory'
import { getPlatform } from '@/platform'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiState } from '@/ui'

const session = useSessionStore()
const router = useRouter()
const canQuit = getPlatform().vlc !== null

const sections = [
  { id: 'compte', label: 'Compte' },
  { id: 'lecture', label: 'Lecture' },
  { id: 'affichage', label: 'Affichage' },
  { id: 'donnees', label: 'Données' },
  { id: 'mises-a-jour', label: 'Mises à jour' },
  { id: 'diagnostic', label: 'Diagnostic' },
  ...(canQuit ? [{ id: 'quitter', label: 'Quitter' }] : []),
]

/** Another account means another catalog: its home page. A failure leads to the connection page by itself. */
async function openAccount(account: Account) {
  if (await session.switchTo(account.id)) await router.push({ name: 'home' })
}

useScrollMemory('reglages')
</script>
