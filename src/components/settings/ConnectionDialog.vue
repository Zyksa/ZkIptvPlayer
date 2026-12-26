<template>
  <UiDialog
    v-model:open="open"
    title="Modifier la connexion"
    description="Vos favoris, vos dossiers et votre historique sont conservés."
  >
    <form :id="formId" class="mt-4 grid gap-3" novalidate :aria-busy="isBusy" @submit.prevent="submit">
      <template v-if="mode === 'credentials'">
        <UiField
          ref="server"
          v-model="values.server"
          label="Adresse du serveur"
          help="Vous pouvez aussi coller ici le nouveau lien de votre fournisseur."
          name="server"
          inputmode="url"
          autocomplete="url"
          autocapitalize="off"
          spellcheck="false"
          :readonly="isBusy"
          :error="errors.server"
          @update:model-value="onServerInput"
        />
        <UiField
          ref="username"
          v-model="values.username"
          label="Identifiant"
          name="username"
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
          :readonly="isBusy"
          :error="errors.username"
          @update:model-value="form.clearErrors('username')"
        />
        <UiPasswordField
          ref="password"
          v-model="values.password"
          name="password"
          :readonly="isBusy"
          :error="errors.password"
          @update:model-value="form.clearErrors('password')"
        />
      </template>
      <template v-else>
        <UiField
          ref="url"
          v-model="values.url"
          label="Adresse de la playlist"
          name="playlist"
          inputmode="url"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :readonly="isBusy"
          :error="errors.url"
          @update:model-value="form.clearErrors('url')"
        />
        <UiField v-model="values.label" label="Nom de la playlist" optional name="playlist-name" autocomplete="off" :readonly="isBusy" />
      </template>
      <div role="alert"><p v-if="formError" class="ui-field-error"><CircleAlert aria-hidden="true" />{{ formError }}</p></div>
      <p class="text-muted" role="status">{{ isSlow ? 'Le serveur met du temps à répondre.' : '' }}</p>
    </form>
    <template #footer="{ close }">
      <UiButton @click="close">Annuler</UiButton>
      <UiButton type="submit" :form="formId" variant="primary" :loading="isBusy">{{ isBusy ? 'Vérification…' : 'Enregistrer' }}</UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, useTemplateRef, watch } from 'vue'
import { CircleAlert } from 'lucide-vue-next'
import { useConnectionForm } from '@/components/connection/use-connection-form'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiDialog, UiField, UiPasswordField, useToast } from '@/ui'

const SLOW_MS = 8_000

const open = defineModel<boolean>('open', { required: true })

const session = useSessionStore()
const toast = useToast()
const form = useConnectionForm()
const { mode, values, errors, formError } = form
const formId = useId()

const isBusy = ref(false)
const isSlow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
/** Changes when the answer being waited for is not wanted any more. */
let attempt = 0

const fields = {
  server: useTemplateRef('server'),
  username: useTemplateRef('username'),
  password: useTemplateRef('password'),
  url: useTemplateRef('url'),
}

function onServerInput() {
  form.clearErrors('server')
  form.readServer()
}

async function focusError() {
  await nextTick()
  const faulty = (Object.keys(fields) as (keyof typeof fields)[]).find((name) => errors[name])
  if (faulty) fields[faulty].value?.focus()
}

async function submit() {
  if (isBusy.value) return
  const draft = form.read()
  if (!draft) return focusError()
  const mine = ++attempt
  isBusy.value = true
  timer = setTimeout(() => { isSlow.value = true }, SLOW_MS)
  // Not `form.send`: with another username, it would open a new account, without the favourites of this one.
  const isSaved = await session.editConnection(draft)
  if (mine !== attempt) return
  stopWaiting()
  if (isSaved) {
    open.value = false
    toast.show({ message: 'Connexion modifiée' })
  } else if (session.error) {
    form.showFailure(session.error)
    await focusError()
  }
}

function stopWaiting() {
  clearTimeout(timer)
  isBusy.value = false
  isSlow.value = false
}

function leave() {
  attempt += 1
  stopWaiting()
  // Once the provider has closed the account, the connection page still needs the reason.
  if (session.phase === 'ready') session.cancel()
}

watch(open, (isOpen) => {
  if (!isOpen) leave()
  else if (session.account) form.prefill(session.account)
})
onBeforeUnmount(() => { if (open.value) leave() })
</script>
