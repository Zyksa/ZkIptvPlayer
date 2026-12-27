<template>
  <main class="connect" tabindex="-1" @keydown.esc="onEscape">
    <GlobalBanner outside />
    <div class="connect-column">
      <header>
        <p class="connect-brand">
          <img src="/logo.svg" alt="" width="40" height="40">
          ZkPlayer
          <UiButton v-if="canReturn" class="ml-auto" variant="quiet" :disabled="isBusy" @click="goBack(router)">
            <template #icon><ArrowLeft aria-hidden="true" /></template>
            Retour
          </UiButton>
        </p>
        <h1 class="screen-title mt-5">{{ heading }}</h1>
        <p class="mt-1 text-lead text-muted">{{ introduction }}</p>
      </header>

      <SavedAccounts v-if="!form.base.value && session.accounts.length > 0" :accounts="session.accounts" :disabled="isBusy" @open="openSaved" />

      <form class="connect-form" novalidate :aria-busy="isBusy" @submit.prevent="submit">
        <template v-if="mode === 'paste'">
          <UiField
            ref="paste"
            v-model="values.paste"
            label="Collez le lien ou le message reçu de votre fournisseur"
            multiline
            rows="3"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="go"
            :readonly="isBusy"
            :error="errors.paste"
            @update:model-value="form.clearErrors('paste')"
            @paste="checkAfterPaste"
            @keydown.enter.exact="onEnter"
          />
          <div class="connect-understood" aria-live="polite">
            <template v-if="understood">
              <dl>
                <template v-if="understood.kind === 'xtream'">
                  <div><dt>Serveur</dt><dd>{{ withoutScheme(understood.server) }}</dd></div>
                  <div><dt>Identifiant</dt><dd>{{ understood.username }}</dd></div>
                  <div><dt>Mot de passe</dt><dd>reconnu</dd></div>
                </template>
                <div v-else><dt>Playlist</dt><dd>{{ hostOf(understood.url) }}</dd></div>
              </dl>
              <UiButton variant="quiet" :disabled="isBusy" @click="correct">Corriger</UiButton>
            </template>
          </div>
        </template>

        <template v-else-if="mode === 'credentials'">
          <UiField
            ref="server"
            v-model="values.server"
            label="Adresse du serveur"
            name="server"
            inputmode="url"
            autocomplete="url"
            autocapitalize="off"
            spellcheck="false"
            placeholder="exemple.com:8080"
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
            placeholder="http://exemple.com/playlist.m3u"
            :readonly="isBusy"
            :error="errors.url"
            @update:model-value="form.clearErrors('url')"
          />
          <UiField
            v-model="values.label"
            label="Nom de la playlist"
            optional
            name="playlist-name"
            autocomplete="off"
            placeholder="Ma playlist"
            :readonly="isBusy"
          />
        </template>

        <UiCheckbox
          v-if="!isUnreachable"
          v-model="remember"
          label="Rester connecté sur cet ordinateur"
          :help="`Vos identifiants sont enregistrés ${isWeb ? 'dans ce navigateur' : 'sur cet ordinateur'}, en clair. Sur un ordinateur partagé, décochez et pensez à vous déconnecter.`"
          :disabled="isBusy"
        />

        <div role="alert"><p v-if="formError" class="ui-field-error"><CircleAlert aria-hidden="true" />{{ formError }}</p></div>

        <div class="flex flex-wrap items-center gap-3">
          <UiButton type="submit" variant="primary" size="lg" :loading="isBusy">{{ isBusy ? 'Connexion…' : submitLabel }}</UiButton>
          <UiButton v-if="isBusy" size="lg" @click="cancel">Annuler</UiButton>
          <UiButton v-else-if="form.base.value" size="lg" @click="changeAccount">Changer de compte</UiButton>
        </div>
        <p class="connect-slow" role="status">{{ isSlow ? 'Le serveur met du temps à répondre.' : '' }}</p>
      </form>

      <nav v-if="!form.base.value" class="connect-modes" aria-label="Autres façons de se connecter">
        <button v-for="other in otherModes" :key="other.mode" type="button" class="ui-item" :disabled="isBusy" @click="choose(other.mode)">
          <component :is="other.icon" aria-hidden="true" />
          {{ other.label }}
        </button>
      </nav>

      <footer class="connect-footer">
        <VlcLine v-if="isWeb" />
        <p>ZkPlayer ne fournit aucune chaîne ni aucun film.</p>
      </footer>
    </div>
  </main>
</template>

<script setup lang="ts">
import '@/components/connection/connection.css'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { ArrowLeft, CircleAlert, ClipboardPaste, KeyRound, ListVideo } from 'lucide-vue-next'
import type { Account } from '@/contracts'
import SavedAccounts from '@/components/connection/SavedAccounts.vue'
import VlcLine from '@/components/connection/VlcLine.vue'
import { useConnectionForm, type ConnectionField, type ConnectionMode } from '@/components/connection/use-connection-form'
import GlobalBanner from '@/components/shell/GlobalBanner.vue'
import { getPlatform } from '@/platform'
import { enterApp, goBack } from '@/router'
import { useSessionStore } from '@/stores/session'
import { UiButton, UiCheckbox, UiField, UiPasswordField } from '@/ui'

const SLOW_MS = 8_000
const MODES = [
  { mode: 'paste', label: 'Coller un lien ou un message', icon: ClipboardPaste },
  { mode: 'credentials', label: "J'ai une adresse, un identifiant et un mot de passe", icon: KeyRound },
  { mode: 'playlist', label: "J'ai un lien de playlist", icon: ListVideo },
] as const

const router = useRouter()
const session = useSessionStore()
const form = useConnectionForm()
const { mode, values, remember, errors, formError, understood } = form
const isWeb = getPlatform().mode === 'web'

const isBusy = computed(() => session.phase === 'connecting')
const canReturn = computed(() => session.phase === 'ready' || (isBusy.value && wasOpen.value))
const wasOpen = ref(session.phase === 'ready')
const otherModes = computed(() => MODES.filter((entry) => entry.mode !== mode.value))

/** The saved account could not be opened, and nothing says that its details are wrong. */
const isUnreachable = ref(false)

const heading = computed(() => {
  if (isUnreachable.value) return 'Impossible de joindre votre serveur'
  if (form.base.value) return 'Reconnectez-vous'
  return session.accounts.length > 0 ? 'Connexion' : 'Connectez votre abonnement'
})
const introduction = computed(() => {
  if (isUnreachable.value) return 'Il est peut-être en panne ou en maintenance. Vos favoris et votre historique sont conservés.'
  const account = form.base.value
  if (!account) return "Il vous faut le lien ou les identifiants reçus de votre fournisseur IPTV."
  if (account.kind === 'm3u') return account.url ? 'Vérifiez votre playlist, puis reconnectez-vous.' : "Il ne manque que l'adresse de votre playlist."
  return account.password ? 'Vérifiez vos identifiants, puis reconnectez-vous.' : 'Il ne manque que votre mot de passe.'
})
const submitLabel = computed(() => (isUnreachable.value ? 'Réessayer' : 'Se connecter'))

const withoutScheme = (address: string) => address.replace(/^https?:\/\//, '')
const hostOf = (url: string) => new URL(url).host

// ---------------------------------------------------------------- focus

const fields = {
  paste: useTemplateRef('paste'),
  server: useTemplateRef('server'),
  username: useTemplateRef('username'),
  password: useTemplateRef('password'),
  url: useTemplateRef('url'),
}
const FIELDS_OF: Record<ConnectionMode, readonly ConnectionField[]> = {
  paste: ['paste'],
  credentials: ['server', 'username', 'password'],
  playlist: ['url'],
}

/** To what has to be corrected, or else to the first field that is still empty. */
async function focusField() {
  await nextTick()
  const candidates = FIELDS_OF[mode.value]
  const field = candidates.find((name) => errors[name]) ?? candidates.find((name) => !values[name]) ?? candidates[0]
  fields[field].value?.focus()
}

// ---------------------------------------------------------------- choices

function choose(next: ConnectionMode) {
  form.choose(next)
  void focusField()
}

function correct() {
  form.correct()
  void focusField()
}

function changeAccount() {
  isUnreachable.value = false
  form.reset()
  void focusField()
}

/** As "Retour" does, unless it would lose what was typed. */
function onEscape(event: KeyboardEvent) {
  if (!canReturn.value || isBusy.value || event.defaultPrevented || event.isComposing) return
  if (event.target instanceof HTMLInputElement && event.target.type !== 'checkbox' && event.target.value) return
  if (event.target instanceof HTMLTextAreaElement && event.target.value) return
  event.preventDefault()
  goBack(router)
}

function onServerInput() {
  form.clearErrors('server')
  form.readServer()
}

async function checkAfterPaste() {
  await nextTick()
  form.checkPaste()
}

function onEnter(event: KeyboardEvent) {
  if (event.isComposing) return
  event.preventDefault()
  void submit()
}

// ---------------------------------------------------------------- connection

let isCancelled = false

async function submit() {
  if (isBusy.value) return
  const draft = form.read()
  if (!draft) return focusField()
  await run(() => form.send(draft))
}

async function openSaved(account: Account) {
  await run(() => session.switchTo(account.id))
}

async function run(attempt: () => Promise<boolean>) {
  isCancelled = false
  form.clearErrors()
  if (await attempt()) return enterApp(router)
  if (isCancelled) return
  showOutcome()
}

/** Why the account is not open, and what to do about it. */
function showOutcome() {
  const { account, error, phase } = session
  if (phase !== 'signed_out') {
    // Another account stays open behind this page.
    if (error) form.showFailure(error)
    return void focusField()
  }
  // A saved account that did not open: its details are shown, to be corrected.
  if (account && account.id !== form.base.value?.id && isIdle()) form.prefill(account)
  isUnreachable.value = form.base.value !== null && (error?.code === 'unreachable' || error?.code === 'timeout')
  if (error) form.showFailure(error)
  void focusField()
}

/** Nothing was typed: the attempt came from a saved account. */
const isIdle = () => mode.value === 'paste' && !values.paste.trim()

function cancel() {
  isCancelled = true
  session.cancel()
  void focusField()
}

const isSlow = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
watch(isBusy, (busy) => {
  clearTimeout(timer)
  isSlow.value = false
  if (busy) timer = setTimeout(() => { isSlow.value = true }, SLOW_MS)
})

onMounted(() => {
  document.title = 'Connexion - ZkPlayer'
  if (session.phase === 'signed_out') showOutcome()
  else void focusField()
})
onBeforeUnmount(() => clearTimeout(timer))

// The error of an attempt, or the attempt itself, means nothing on another screen.
onBeforeRouteLeave(() => {
  if (!isBusy.value) {
    if (Object.keys(errors).length > 0 || formError.value) session.cancel()
    return
  }
  isCancelled = true
  session.cancel()
})
</script>
