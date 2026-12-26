<template>
  <section aria-labelledby="saved-accounts">
    <h2 id="saved-accounts" class="font-semibold">{{ accounts.length > 1 ? 'Vos comptes' : 'Votre compte' }}</h2>
    <ul class="mt-2 grid gap-1">
      <li v-for="account in accounts" :key="account.id" class="saved-account">
        <button type="button" class="saved-account-open" :disabled="disabled" @click="emit('open', account)">
          <span class="account-initials" aria-hidden="true">{{ accountInitials(accountName(account)) }}</span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-semibold">{{ accountName(account) }}</span>
            <span class="block break-words text-caption text-muted">{{ describeAccount(account) }}</span>
          </span>
        </button>
        <UiIconButton :label="`Oublier le compte ${accountName(account)}`" :disabled="disabled" @click="ask(account)">
          <Trash2 aria-hidden="true" />
        </UiIconButton>
      </li>
    </ul>

    <UiDialog
      v-model:open="isAsking"
      alert
      size="sm"
      :title="`Oublier le compte ${target ? accountName(target) : ''} ?`"
      description="Ses favoris, ses dossiers et son historique seront effacés de cet ordinateur. Vous ne pourrez pas les récupérer."
    >
      <template #footer="{ close }">
        <UiButton data-autofocus @click="close">Annuler</UiButton>
        <UiButton variant="danger" @click="forget">Oublier ce compte</UiButton>
      </template>
    </UiDialog>
  </section>
</template>

<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { Trash2 } from 'lucide-vue-next'
import type { Account } from '@/contracts'
import { accountInitials, accountName, accountOrigin } from '@/components/shell/account-text'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiDialog, UiIconButton } from '@/ui'

defineProps<{ accounts: readonly Account[]; disabled?: boolean }>()
const emit = defineEmits<{ open: [account: Account] }>()

const session = useSessionStore()
const isAsking = ref(false)
const target = shallowRef<Account | null>(null)

function describeAccount(account: Account): string {
  const origin = accountOrigin(account)
  if (session.phase === 'ready' && session.account?.id === account.id) return `${origin}, ouvert en ce moment`
  if (account.kind === 'xtream') return account.password ? origin : `${origin}, mot de passe à saisir`
  return account.url ? origin : `${origin}, adresse à saisir`
}

function ask(account: Account) {
  target.value = account
  isAsking.value = true
}

function forget() {
  isAsking.value = false
  if (target.value) void session.removeAccount(target.value.id)
}
</script>
