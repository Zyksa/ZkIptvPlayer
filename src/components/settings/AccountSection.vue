<template>
  <SettingsSection id="compte" title="Compte">
    <UiBanner v-if="providerError" tone="warning">
      {{ providerError }}
      <template #actions>
        <UiButton :loading="isAsked" @click="updateCatalog">{{ isAsked ? 'Nouvel essai…' : 'Réessayer' }}</UiButton>
      </template>
    </UiBanner>

    <div class="settings-account">
      <span class="account-initials" aria-hidden="true">{{ accountInitials(name) }}</span>
      <p class="settings-account-name">{{ name }}</p>
    </div>

    <dl class="settings-facts">
      <template v-if="account.kind === 'xtream'">
        <dt>État</dt>
        <dd>{{ state }}</dd>
        <dt>Expiration</dt>
        <dd>{{ expiry }}</dd>
        <template v-if="screens"><dt>Écrans en même temps</dt><dd>{{ screens }}</dd></template>
      </template>
      <dt>{{ account.kind === 'xtream' ? 'Serveur' : 'Origine de la playlist' }}</dt>
      <dd>{{ accountOrigin(account) }}</dd>
      <dt>Connexion chiffrée</dt>
      <dd>{{ encryption }}</dd>
      <dt>{{ account.kind === 'xtream' ? 'Catalogue' : 'Playlist reçue' }}</dt>
      <dd>{{ catalogState }}</dd>
    </dl>

    <div class="settings-buttons">
      <UiButton @click="isEditing = true">Modifier la connexion</UiButton>
      <UiButton :loading="isUpdating" @click="updateCatalog">{{ isUpdating ? 'Actualisation…' : 'Actualiser le catalogue' }}</UiButton>
      <UiButton @click="askSignOut()">Se déconnecter</UiButton>
    </div>

    <UiSwitch
      :key="switchKey"
      :model-value="account.remember"
      label="Rester connecté sur cet ordinateur"
      :help="rememberHelp"
      @update:model-value="changeRemember"
    />

    <SavedAccounts v-if="session.accounts.length > 1" :accounts="session.accounts" @open="emit('open', $event)" />
    <div><UiButton :to="{ name: 'connect' }"><template #icon><Plus aria-hidden="true" /></template>Ajouter un compte</UiButton></div>

    <ConnectionDialog v-model:open="isEditing" />
  </SettingsSection>
</template>

<script setup lang="ts">
import '@/components/connection/connection.css'
import { computed, ref } from 'vue'
import { Plus } from 'lucide-vue-next'
import type { Account } from '@/contracts'
import SavedAccounts from '@/components/connection/SavedAccounts.vue'
import { accountInitials, accountName, accountOrigin } from '@/components/shell/account-text'
import { formatMoment, useCatalogUpdate } from '@/components/shell/catalog-update'
import { askSignOut } from '@/components/shell/sign-out'
import { errorMessage } from '@/domain/messages'
import { getPlatform } from '@/platform'
import { useSessionStore } from '@/stores/session'
import { UiBanner, UiButton, UiSwitch, useToast } from '@/ui'
import ConnectionDialog from './ConnectionDialog.vue'
import SettingsSection from './SettingsSection.vue'
import { STATUS_LABELS, isEncrypted } from './diagnostic'
import { rememberAccount } from './remember-account'

const props = defineProps<{ account: Account }>()
const emit = defineEmits<{ open: [account: Account] }>()

const session = useSessionStore()
const toast = useToast()
const { isUpdating, isAsked, updatedAt, update } = useCatalogUpdate()
const isEditing = ref(false)

const dateFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

const name = computed(() => accountName(props.account))
const state = computed(() => {
  if (session.status) return STATUS_LABELS[session.status.status]
  return session.error ? 'Inconnu pour le moment' : 'Vérification…'
})
const expiry = computed(() => {
  if (!session.status) return state.value
  const { expiresAt } = session.status
  return expiresAt === null ? 'Illimité' : dateFormat.format(expiresAt * 1_000)
})
const screens = computed(() => {
  const { maxConnections, activeConnections } = session.status ?? {}
  if (!maxConnections) return ''
  return activeConnections ? `${maxConnections} au maximum, ${activeConnections} en cours` : `${maxConnections} au maximum`
})
const encryption = computed(() => (isEncrypted(props.account)
  ? 'Oui'
  : 'Non, vos identifiants circulent en clair. Demandez à votre fournisseur une adresse en https.'))
const catalogState = computed(() => {
  if (updatedAt.value !== null) return `${props.account.kind === 'xtream' ? 'Actualisé le' : 'Le'} ${formatMoment(updatedAt.value)}`
  return isUpdating.value ? 'Chargement…' : 'Pas encore reçu'
})

/** The banner of the shell stays hidden on this screen. While the form is open, the error is about what was typed there. */
const providerError = computed(() => {
  if (!session.error || isEditing.value) return ''
  const { code } = session.error
  return code === 'unreachable' || code === 'timeout' ? 'Serveur injoignable. Vous voyez le dernier catalogue connu.' : errorMessage(session.error)
})

async function updateCatalog() {
  if (await update()) toast.show({ message: 'Catalogue actualisé' })
}

// ---------------------------------------------------------------- "Rester connecté"

const place = getPlatform().mode === 'web' ? 'dans ce navigateur' : 'sur cet ordinateur'
const secret = computed(() => (props.account.kind === 'xtream' ? 'mot de passe' : 'lien de playlist'))
const rememberHelp = computed(() => (props.account.remember
  ? `Votre ${secret.value} est enregistré ${place}, en clair. Désactivez sur un ordinateur partagé.`
  : `Votre ${secret.value} n'est pas enregistré. Il faudra le saisir à la prochaine ouverture.`))

/** Draws the switch again after a refusal: it has already moved. */
const switchKey = ref(0)

function changeRemember(remember: boolean) {
  if (!rememberAccount(props.account, remember)) {
    switchKey.value += 1
    toast.show({ message: "Ce choix n'a pas pu être enregistré.", tone: 'error' })
  }
}
</script>
