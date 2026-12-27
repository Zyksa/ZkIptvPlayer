<template>
  <UiDialog
    v-model:open="isOpen"
    alert
    size="sm"
    title="Se déconnecter ?"
    :description="`${isPlaylist ? 'L\'adresse de votre playlist' : 'Votre mot de passe'} ne sera plus enregistré ici. Il faudra le saisir à la prochaine connexion.`"
  >
    <UiCheckbox
      v-model="erase"
      class="mt-3"
      label="Effacer aussi mes données"
      help="Favoris, dossiers et historique de ce compte. Vous ne pourrez pas les récupérer."
    />
    <template #footer="{ close }">
      <UiButton data-autofocus @click="close">Annuler</UiButton>
      <UiButton :variant="erase ? 'danger' : 'primary'" @click="confirm">
        {{ erase ? 'Se déconnecter et effacer mes données' : 'Se déconnecter' }}
      </UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiCheckbox, UiDialog } from '@/ui'
import { signOutDialog } from './sign-out'

const { isOpen, erase } = signOutDialog
const session = useSessionStore()
const route = useRoute()
watch(() => route.fullPath, () => { isOpen.value = false })
const isPlaylist = computed(() => session.account?.kind === 'm3u')

function confirm() {
  isOpen.value = false
  void session.signOut({ eraseData: erase.value })
}
</script>
