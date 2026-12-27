// State of the connection page: what was typed, what is wrong with it, and what is sent.
import { computed, reactive, ref, shallowRef } from 'vue'
import { AppError, type Account, type AccountDraft, type AppErrorCode } from '@/contracts'
import { parseConnectionInput, parsePlaylistUrl, parseServerAddress, parseXtreamLink } from '@/domain/connection-input'
import { errorMessage } from '@/domain/messages'
import { useSessionStore } from '@/stores/session'

export type ConnectionMode = 'paste' | 'credentials' | 'playlist'
export type ConnectionField = 'paste' | 'server' | 'username' | 'password' | 'url'

/** The address is wrong, or whatever answers there is. */
const ADDRESS_ERRORS: readonly AppErrorCode[] = ['invalid_url', 'unreachable', 'timeout', 'not_iptv', 'empty_playlist', 'too_large', 'http']
const UNREADABLE = "Aucune adresse ni aucun identifiant n'a été reconnu. Collez le message en entier, ou choisissez une autre façon de vous connecter."

export function useConnectionForm() {
  const session = useSessionStore()

  const mode = ref<ConnectionMode>('paste')
  const values = reactive({ paste: '', server: '', username: '', password: '', url: '', label: '' })
  const remember = ref(true)
  /** Saved account the fields were filled in from. */
  const base = shallowRef<Account | null>(null)
  const errors = reactive<Partial<Record<ConnectionField, string>>>({})
  /** Neither about a field nor about what was typed. */
  const formError = ref('')

  const understood = computed(() => parseConnectionInput(values.paste))

  function clearErrors(field?: ConnectionField) {
    formError.value = ''
    if (field) delete errors[field]
    else for (const key of Object.keys(errors) as ConnectionField[]) delete errors[key]
  }

  function choose(next: ConnectionMode) {
    mode.value = next
    clearErrors()
  }

  /** From what was pasted to separate fields, to correct one of them. */
  function correct() {
    const draft = understood.value
    if (!draft) return
    fill(draft)
    choose(draft.kind === 'xtream' ? 'credentials' : 'playlist')
  }

  function fill(draft: AccountDraft) {
    if (draft.kind === 'xtream') Object.assign(values, { server: draft.server, username: draft.username, password: draft.password })
    else Object.assign(values, { url: draft.url, label: draft.label ?? '' })
  }

  function prefill(account: Account) {
    base.value = account
    remember.value = account.remember
    if (account.kind === 'xtream') {
      Object.assign(values, { server: account.server, username: account.username, password: account.password ?? '' })
      choose('credentials')
    } else {
      Object.assign(values, { url: account.url ?? '', label: account.label })
      choose('playlist')
    }
  }

  function reset() {
    base.value = null
    remember.value = true
    for (const key of Object.keys(values) as (keyof typeof values)[]) values[key] = ''
    choose('paste')
  }

  /** A whole link is often pasted where only the server is asked for. */
  function readServer() {
    const link = parseXtreamLink(values.server)
    if (link) fill(link)
  }

  function checkPaste() {
    if (values.paste.trim() && !understood.value) errors.paste = UNREADABLE
  }

  /** What to send. Null, with an error on each faulty field, when something is missing. */
  function read(): AccountDraft | null {
    clearErrors()
    if (mode.value === 'paste') {
      if (!values.paste.trim()) errors.paste = 'Collez le lien ou le message reçu de votre fournisseur.'
      else checkPaste()
      return understood.value
    }
    if (mode.value === 'playlist') {
      const url = parsePlaylistUrl(values.url)
      if (!url) errors.url = values.url.trim() ? "Cette adresse n'est pas celle d'une playlist." : "Saisissez l'adresse de votre playlist."
      return url ? { kind: 'm3u', url, label: values.label.trim() || undefined } : null
    }
    const server = parseServerAddress(values.server)
    const username = values.username.trim()
    // Often pasted, with the space or the line break that followed it.
    const password = values.password.trim()
    if (!server) errors.server = values.server.trim() ? errorMessage('invalid_url') : "Saisissez l'adresse du serveur."
    if (!username) errors.username = 'Saisissez votre identifiant.'
    if (!password) errors.password = 'Saisissez votre mot de passe.'
    return server && username && password ? { kind: 'xtream', server, username, password } : null
  }

  function showFailure(cause: AppError) {
    const { code } = cause
    const message = errorMessage(cause)
    const isAboutAddress = ADDRESS_ERRORS.includes(code)
    if (!isAboutAddress && code !== 'bad_credentials') formError.value = message
    else if (mode.value === 'paste') errors.paste = message
    else if (mode.value === 'playlist') errors.url = code === 'bad_credentials' ? 'Le serveur refuse cette adresse. Demandez-en une nouvelle à votre fournisseur.' : message
    else errors[isAboutAddress ? 'server' : 'password'] = message
  }

  const isUntouched = (draft: AccountDraft, account: Account) => (account.kind === 'xtream'
    ? draft.kind === 'xtream' && draft.server === account.server && draft.username === account.username && draft.password === account.password
    : draft.kind === 'm3u' && draft.url === account.url && (draft.label ?? account.label) === account.label)

  /** Resolves to true once the account is open. */
  async function send(draft: AccountDraft): Promise<boolean> {
    const account = base.value
    if (account && account.id === session.account?.id && remember.value === account.remember) {
      if (isUntouched(draft, account)) {
        await session.retry()
        return session.phase === 'ready'
      }
      // The provider moved to another address: favourites and history stay with the account.
      if (account.kind === 'xtream' && draft.kind === 'xtream' && draft.username === account.username && draft.server !== account.server) {
        return session.editConnection(draft)
      }
    }
    return session.signIn(draft, { remember: remember.value })
  }

  return {
    mode, values, remember, base, errors, formError, understood,
    clearErrors, choose, correct, prefill, reset, readServer, checkPaste, read, showFailure, send,
  }
}
