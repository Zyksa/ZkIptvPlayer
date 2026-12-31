import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { SavedMedia } from '../../src/contracts'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'

const SIZES = [{ width: 1366, height: 768 }, { width: 900, height: 600 }, { width: 360, height: 740 }]

const link = (server: string, username: string) => `${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`
const pasteField = (page: Page) => page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' })
const submit = (page: Page) => page.getByRole('button', { name: 'Se connecter' })
const accountMenu = (page: Page, name: string) => page.getByRole('button', { name }).and(page.locator('[aria-haspopup="menu"]'))

async function signIn(page: Page, server: string, username: string, address = '/') {
  await page.goto(address)
  await pasteField(page).fill(link(server, username))
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()
}

async function openCredentials(page: Page) {
  await page.getByRole('button', { name: "J'ai une adresse, un identifiant et un mot de passe" }).click()
  await expect(page.getByLabel('Adresse du serveur')).toBeFocused()
}

// These two act as a screen would, whatever the screens look like.
interface VueContainer extends Element {
  __vue_app__: { config: { globalProperties: {
    $router: { push(address: string): Promise<unknown> }
    $pinia: { _s: Map<string, { play(media: unknown, options: unknown): Promise<void> }> }
  } } }
}
async function play(page: Page, media: SavedMedia, siblings: { id: string; title: string }[] = []) {
  await page.evaluate(([asked, list]) => {
    const { $pinia } = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties
    const channels = list.map((item) => ({ ...item, kind: 'live', categoryId: '1' }))
    void $pinia._s.get('playback')!.play(asked, { siblings: channels })
  }, [media, siblings] as const)
}
async function follow(page: Page, address: string) {
  await page.evaluate(async (to) => {
    await document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$router.push(to)
  }, address)
}
const film = (id: string): SavedMedia => ({ key: `movie:${id}`, kind: 'movie', id, title: `Film ${id}` })
const channel = (id: string): SavedMedia => ({ key: `live:${id}`, kind: 'live', id, title: `Chaîne ${id}` })

async function expectAccessible(page: Page) {
  // A colour measured in the middle of a transition is not a colour of the interface.
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([])
}
/** The catalogs kept by the browser: how many there are, or none any more. */
function catalogStore(page: Page, action: 'count' | 'clear'): Promise<number> {
  return page.evaluate(async (asked) => {
    const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const [{ name = '' } = {}] = await indexedDB.databases()
    if (!name) return 0
    const database = await done(indexedDB.open(name))
    const store = database.transaction(database.objectStoreNames, 'readwrite').objectStore(database.objectStoreNames[0])
    if (asked === 'clear') await done(store.clear())
    const count = await done(store.count())
    database.close()
    return count
  }, action)
}
async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

/** Nothing secret may reach the console, nor the addresses kept by the browser history. */
test.beforeEach(async ({ page }) => {
  const secret = new RegExp(PASSWORD)
  page.on('console', (message) => expect.soft(message.text(), 'console').not.toMatch(secret))
  page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
  page.on('framenavigated', (frame) => expect.soft(frame.url(), 'address').not.toMatch(secret))
})

/** The screens without any frame: their content is in the middle of the window. */
async function expectCentered(page: Page) {
  const window = page.viewportSize()!
  const main = (await page.getByRole('main').boundingBox())!
  const logo = (await page.getByRole('main').locator('img').boundingBox())!
  expect(main.height).toBe(window.height)
  expect(Math.abs(logo.x + logo.width / 2 - window.width / 2)).toBeLessThan(10)
  expect(logo.y).toBeGreaterThan(window.height / 5)
}

test.describe('first launch', () => {
  test('one paste and Enter lead to the catalog', async ({ page, app }) => {
    await page.goto('/')
    await expect(pasteField(page)).toBeFocused()
    await expect(page.getByText('VLC est prêt sur cet ordinateur')).toBeVisible()
    await expect(page.getByText('ZkPlayer ne fournit aucune chaîne ni aucun film.')).toBeVisible()

    await pasteField(page).fill(`Bonjour, voici vos accès\nServeur : ${app.provider.url}\nIdentifiant : demo-message\nMot de passe : ${PASSWORD}`)
    const form = page.locator('form')
    await expect(form.getByText('demo-message', { exact: true })).toBeVisible()
    await expect(form.getByText('reconnu')).toBeVisible()
    await page.keyboard.press('Enter')

    await expect(page).toHaveURL(/#\/$/)
    await expect(page).toHaveTitle('Accueil - ZkPlayer')
    await expect(navigation(page).getByRole('link', { name: 'TV en direct' })).toContainText(/3\s200/)
  })

  test('signs in with a server, a username and a password', async ({ page, app }) => {
    await page.goto('/')
    await openCredentials(page)
    await expect(page.getByLabel('Identifiant')).toHaveAttribute('autocomplete', 'username')
    await expect(page.getByLabel('Mot de passe', { exact: true })).toHaveAttribute('autocomplete', 'current-password')
    // Without http://, as providers often write it.
    await page.getByLabel('Adresse du serveur').fill(app.provider.url.replace('http://', ''))
    await page.getByLabel('Identifiant').fill('demo-fields')
    // With the space that often comes along with a copy.
    await page.getByLabel('Mot de passe', { exact: true }).fill(`${PASSWORD} `)
    await submit(page).click()
    await expect(accountMenu(page, 'demo-fields')).toBeVisible()
  })

  test('signs in with a playlist, and names it', async ({ page, app }) => {
    await page.goto('/')
    await page.getByRole('button', { name: "J'ai un lien de playlist" }).click()
    await page.getByLabel('Adresse de la playlist').fill(`${app.provider.url}/playlist/demo.m3u?token=t1`)
    await page.getByLabel('Nom de la playlist').fill('Salon')
    await submit(page).click()
    await expect(accountMenu(page, 'Salon')).toContainText('Playlist')
  })

  test('a whole link pasted as the server fills in the other fields', async ({ page, app }) => {
    await page.goto('/')
    await openCredentials(page)
    await page.getByLabel('Adresse du serveur').fill(link(app.provider.url, 'demo-link'))
    await expect(page.getByLabel('Adresse du serveur')).toHaveValue(app.provider.url)
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-link')
  })

  test('works without VLC, and says so', async ({ page, app }) => {
    app.vlc.setMode('missing')
    await page.goto('/')
    await expect(page.getByText("VLC n'est pas installé.")).toBeVisible()
    await expect(page.getByRole('link', { name: 'Télécharger VLC' })).toHaveAttribute('href', 'https://www.videolan.org/vlc/')
    app.vlc.setMode('ok')
    await page.getByRole('button', { name: 'Vérifier à nouveau' }).click()
    await expect(page.getByText('VLC est prêt sur cet ordinateur')).toBeVisible()
  })

  test('asks for the account before a page, then opens that page', async ({ page, app }) => {
    await page.goto('/#/films?tri=rating')
    await expect(page).toHaveURL(/#\/connexion$/)
    await pasteField(page).fill(link(app.provider.url, 'demo-intended'))
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/films\?tri=rating$/)
  })
})

test.describe('connection errors', () => {
  const cases = [
    { username: 'badpassword', message: 'Identifiant ou mot de passe incorrect.', field: 'Mot de passe' },
    { username: 'html', message: 'Cette adresse ne correspond pas à un serveur IPTV.', field: 'Adresse du serveur' },
    { username: 'error500', message: 'Le serveur a renvoyé une erreur.', field: 'Adresse du serveur' },
    { username: 'offline', message: 'Le serveur ne répond pas.', field: 'Adresse du serveur' },
    { username: 'expired', message: 'Votre abonnement a expiré.', field: null },
    { username: 'disabled', message: 'Ce compte est désactivé.', field: null },
  ]
  for (const { username, message, field } of cases) {
    test(`${username} is explained next to the right field`, async ({ page, app }) => {
      await page.goto('/')
      await openCredentials(page)
      await page.getByLabel('Adresse du serveur').fill(app.provider.url)
      await page.getByLabel('Identifiant').fill(username)
      await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD)
      await page.keyboard.press('Enter')
      const error = page.getByText(message)
      await expect(error).toBeVisible()
      if (field) {
        await expect(page.getByLabel(field, { exact: true })).toBeFocused()
        await expect(page.getByLabel(field, { exact: true })).toHaveAccessibleDescription(new RegExp(message.replaceAll('.', '\\.')))
      } else await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible()
      await expectAccessible(page)

      await page.getByRole('button', { name: 'Coller un lien ou un message' }).click()
      await expect(error).toBeHidden()
    })
  }

  test('unreadable text and empty fields are refused without any request', async ({ page }) => {
    await page.goto('/')
    await pasteField(page).fill('bonjour')
    await page.keyboard.press('Enter')
    await expect(page.getByText("Aucune adresse ni aucun identifiant n'a été reconnu.")).toBeVisible()
    await openCredentials(page)
    await submit(page).click()
    await expect(page.getByText("Saisissez l'adresse du serveur.")).toBeVisible()
    await expect(page.getByText('Saisissez votre identifiant.')).toBeVisible()
    await expect(page.getByText('Saisissez votre mot de passe.')).toBeVisible()
    await expect(page.getByLabel('Adresse du serveur')).toBeFocused()
  })

  test('a slow server can be waited for or given up', async ({ page, app }) => {
    await page.goto('/')
    await pasteField(page).fill(link(app.provider.url, 'silent'))
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Connexion…' })).toBeVisible()
    await expect(pasteField(page)).not.toBeEditable()
    await expect(page.getByText('Le serveur met du temps à répondre.')).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Annuler' }).click()
    await expect(submit(page)).toBeVisible()
    await expect(pasteField(page)).toBeFocused()

    await pasteField(page).fill(link(app.provider.url, 'slow-1'))
    await page.keyboard.press('Enter')
    await expect(navigation(page)).toBeVisible({ timeout: 20_000 })
  })
})

test.describe('next launches', () => {
  test('the session comes back on the same page, without asking anything', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-again')
    await navigation(page).getByRole('link', { name: 'Films' }).click()
    await expect(page).toHaveURL(/#\/films$/)
    await page.reload()
    await expect(navigation(page).getByRole('link', { name: 'Films' })).toHaveAttribute('aria-current', 'page')
    await expect(page).toHaveURL(/#\/films$/)
  })

  test('the kept catalog stays usable when the provider does not answer', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-cached')
    await expect(navigation(page).getByRole('link', { name: 'Séries' })).toContainText(/1\s800/)
    await expect.poll(() => catalogStore(page, 'count')).toBe(3)
    app.provider.setFailure('demo-cached', 'offline')
    await page.reload()
    await expect(page.getByText(/Serveur injoignable\. Catalogue du/)).toBeVisible()
    await expect(navigation(page).getByRole('link', { name: 'Films' })).toContainText(/6\s500/)
    app.provider.setFailure('demo-cached', null)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByText(/Serveur injoignable/)).toBeHidden()
  })

  test('without any catalog, the page explains the failure and keeps what was typed', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-lost')
    await navigation(page).getByRole('link', { name: 'Séries' }).click()
    await expect(page).toHaveURL(/#\/series$/)
    await expect.poll(() => catalogStore(page, 'count')).toBe(3)
    app.provider.setFailure('demo-lost', 'offline')
    await catalogStore(page, 'clear')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Impossible de joindre votre serveur' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-lost')
    await expect(page.getByRole('button', { name: 'Changer de compte' })).toBeInViewport()
    await expectAccessible(page)

    app.provider.setFailure('demo-lost', null)
    await page.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page).toHaveURL(/#\/series$/)
  })

  test('a provider that stays silent at startup does not trap anyone', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-wait')
    await expect.poll(() => catalogStore(page, 'count')).toBe(3)
    await catalogStore(page, 'clear')
    app.provider.setFailure('demo-wait', 'silent')
    await page.reload()
    await expect(page.getByText('Restauration de votre session').first()).toBeVisible()
    await expectCentered(page)
    await expect(page.getByText('Le serveur met du temps à répondre.')).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Annuler' }).click()
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-wait')
    await page.getByRole('button', { name: 'Changer de compte' }).click()
    await expect(pasteField(page)).toBeFocused()
  })

  test('says when the local server is stopped, and when it is back', async ({ page, app }) => {
    test.slow()
    await signIn(page, app.provider.url, 'demo-stopped')
    await page.route('**/api/**', (route) => route.abort('connectionrefused'))
    const banner = page.getByRole('alert').filter({ hasText: 'ZkPlayer est arrêté. Relancez-le depuis son icône.' })
    await expect(banner).toBeVisible({ timeout: 15_000 })
    await page.unroute('**/api/**')
    await expect(banner).toBeHidden({ timeout: 15_000 })
  })

  test('nothing stays on a shared computer', async ({ page, app, context }) => {
    await page.goto('/')
    await pasteField(page).fill(link(app.provider.url, 'demo-shared'))
    await page.getByRole('checkbox', { name: 'Rester connecté sur cet ordinateur' }).uncheck()
    await submit(page).click()
    await expect(navigation(page)).toBeVisible()
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(PASSWORD)
    const other = await context.newPage()
    await other.goto('/')
    await expect(pasteField(other)).toBeVisible()
  })
})

test.describe('messages', () => {
  test('says once that changes are not saved when the storage is full', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-full')
    await page.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
    })
    await play(page, film('1'))
    const message = page.getByText('Espace de stockage plein, vos derniers changements ne sont pas enregistrés.')
    await expect(message).toBeVisible()
    await page.getByRole('button', { name: 'Masquer ce message' }).click()
    await play(page, film('2'))
    await expect(page.getByRole('region', { name: 'Lecture en cours' })).toContainText('Film 2')
    await expect(message).toBeHidden()
  })

  test('announces a new version, which can be put aside', async ({ page, app }) => {
    await page.route('**/api/info', (route) => route.fulfill({
      json: { version: '2.0.3', latestVersion: '2.1.0', releaseUrl: 'https://example.com/release' },
    }))
    await signIn(page, app.provider.url, 'demo-version')
    await expect(page.getByText('ZkPlayer 2.1.0 est disponible.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Voir la nouvelle version' })).toHaveAttribute('href', 'https://example.com/release')
    await page.getByRole('button', { name: 'Masquer ce message' }).click()
    await expect(page.getByText(/est disponible/)).toBeHidden()
  })
})

test.describe('automatic update', () => {
  /** Answers in place of the local server, which only updates the published archive. */
  async function offerUpdate(page: Page) {
    const server = { version: '2.0.3', phase: 'idle', progress: null as number | null, isGone: false, asked: 0 }
    await page.route('**/api/info', (call) => call.fulfill({
      json: { version: server.version, latestVersion: '2.1.0', releaseUrl: 'https://example.com/release', canUpdate: true },
    }))
    await page.route('**/api/update', (call) => {
      if (server.isGone) return call.abort('connectionrefused')
      if (call.request().method() === 'POST') {
        server.asked += 1
        Object.assign(server, { phase: 'downloading', progress: 0.4 })
      }
      const { version, phase, progress } = server
      return call.fulfill({ json: { version, phase, progress } })
    })
    await page.route('**/api/update/cancel', (call) => {
      Object.assign(server, { phase: 'idle', progress: null })
      return call.fulfill({ json: { version: server.version, phase: 'idle', progress: null } })
    })
    return server
  }
  const title = (page: Page) => page.getByText('Mise à jour vers ZkPlayer 2.1.0')
  const postpone = (page: Page) => page.getByRole('button', { name: 'Plus tard' })

  test('installs the latest version at the opening, then loads the page again', async ({ page }) => {
    const server = await offerUpdate(page)
    await page.goto('/')
    await expect(title(page)).toBeVisible()
    await expect(page.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40')
    await expectAccessible(page)
    Object.assign(server, { phase: 'installing', progress: null })
    await expect(postpone(page)).toBeHidden()
    server.isGone = true
    await page.waitForTimeout(1_000)
    await expect(title(page)).toBeVisible()

    const reloaded = page.waitForEvent('load')
    Object.assign(server, { version: '2.1.0', phase: 'idle', isGone: false })
    await reloaded
    await expect(pasteField(page)).toBeVisible()
    await expect(page.getByText(/est disponible/)).toBeHidden()
    expect(server.asked).toBe(1)
  })

  test('can be put off, and does not insist in this tab', async ({ page }) => {
    const server = await offerUpdate(page)
    await page.goto('/')
    await postpone(page).click()
    await expect(pasteField(page)).toBeVisible()
    await page.reload()
    const update = page.getByRole('button', { name: 'Mettre à jour' })
    await expect(update).toBeVisible()
    await expect(title(page)).toBeHidden()
    expect(server.asked).toBe(1)
    await update.click()
    await expect(title(page)).toBeVisible()
    expect(server.asked).toBe(2)
  })

  test('gives the application back when it fails', async ({ page }) => {
    const server = await offerUpdate(page)
    await page.goto('/')
    await expect(title(page)).toBeVisible()
    server.phase = 'failed'
    await expect(page.getByText('La mise à jour a échoué.')).toBeVisible()
    await expect(pasteField(page)).toBeVisible()
  })

  test('waits for the end of the film', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-film')
    await play(page, film('1'))
    await expect(page.getByRole('region', { name: 'Lecture en cours' })).toContainText('Film 1')
    const server = await offerUpdate(page)
    await page.reload()
    await page.getByRole('button', { name: 'Mettre à jour' }).click()
    await expect(page.getByText("Arrêtez d'abord la vidéo en cours")).toBeVisible()
    expect(server.asked).toBe(0)
  })
})

test.describe('accounts', () => {
  test('signing out keeps the account but not its password', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-out')
    await accountMenu(page, 'demo-out').click()
    await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeFocused()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Se déconnecter' }).click()
    await expect(page).toHaveURL(/#\/connexion$/)
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(PASSWORD)

    await page.getByRole('button', { name: /demo-out.*mot de passe à saisir/s }).click()
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-out')
    await expect(page.getByLabel('Mot de passe', { exact: true })).toBeFocused()
    await page.keyboard.type(PASSWORD)
    await page.keyboard.press('Enter')
    await expect(accountMenu(page, 'demo-out')).toBeVisible()
  })

  test('signing out can erase everything', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-erase')
    await accountMenu(page, 'demo-erase').click()
    await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
    await page.getByRole('checkbox', { name: 'Effacer aussi mes données' }).check()
    await page.getByRole('button', { name: 'Se déconnecter et effacer mes données' }).click()
    await expect(page.getByRole('heading', { name: 'Connectez votre abonnement' })).toBeVisible()
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('demo-erase')
  })

  test('adds a second account, and a failure leaves the first one open', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-one')
    await accountMenu(page, 'demo-one').click()
    await page.getByRole('menuitem', { name: 'Changer de compte' }).click()
    await expect(page.getByRole('button', { name: /demo-one.*ouvert en ce moment/s })).toBeVisible()
    await pasteField(page).fill(link(app.provider.url, 'expired'))
    await page.keyboard.press('Enter')
    await expect(page.getByText('Votre abonnement a expiré.')).toBeVisible()
    await page.getByRole('button', { name: 'Retour' }).click()
    await expect(accountMenu(page, 'demo-one')).toBeVisible()
    await expect(page.getByText('Votre abonnement a expiré.')).toBeHidden()

    await accountMenu(page, 'demo-one').click()
    await page.getByRole('menuitem', { name: 'Changer de compte' }).click()
    await pasteField(page).fill(link(app.provider.url, 'demo-two'))
    await page.keyboard.press('Enter')
    await expect(accountMenu(page, 'demo-two')).toBeVisible()
    await accountMenu(page, 'demo-two').click()
    await page.getByRole('menuitem', { name: 'Changer de compte' }).click()
    await page.getByRole('button', { name: /^\S*\s*demo-one/ }).click()
    await expect(accountMenu(page, 'demo-one')).toBeVisible()
  })

  test('quitting stops ZkPlayer for good', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-quit')
    // The server of the tests has to survive.
    await page.route('**/api/quit', (route) => route.fulfill({ json: { ok: true } }))
    await accountMenu(page, 'demo-quit').click()
    await page.getByRole('menuitem', { name: 'Quitter ZkPlayer' }).click()
    await expect(page.getByText('ZkPlayer est arrêté', { exact: true })).toBeVisible()
    await expectCentered(page)
  })
})

test.describe('navigation', () => {
  test('Retour, Échap and the browser come back to the previous page', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-back')
    const back = page.getByRole('button', { name: 'Retour', exact: true })
    await expect(back).toBeDisabled()
    await navigation(page).getByRole('link', { name: 'Films' }).click()
    await follow(page, '/films?dossier=1')
    await follow(page, '/films/10')
    await expect(navigation(page).getByRole('link', { name: 'Films' })).toHaveAttribute('aria-current', 'true')
    await page.goBack()
    await expect(page).toHaveURL(/#\/films\?dossier=1$/)
    await page.goForward()
    await back.click()
    await expect(page).toHaveURL(/#\/films\?dossier=1$/)
    await page.goForward()
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/#\/films\?dossier=1$/)
  })

  test('a page opened directly still has a way back', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-direct')
    await page.goto('about:blank')
    await page.goto('/#/series/12?saison=2')
    await page.getByRole('button', { name: 'Retour', exact: true }).click()
    await expect(page).toHaveURL(/#\/series$/)
  })

  test('the search starts anywhere, and leads back where it started', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-search')
    await page.goto('/#/films?dossier=1&tri=rating')
    await expect(page).toHaveTitle('Films - ZkPlayer')
    const field = page.getByRole('searchbox', { name: 'Rechercher' })
    await page.keyboard.press('/')
    await expect(field).toBeFocused()
    await page.keyboard.type('phare')
    await expect(page).toHaveURL(/#\/recherche\?q=phare&type=films&dans=1$/)
    await expect(field).toBeFocused()
    await page.keyboard.type(' bleu')
    await expect(page).toHaveURL(/q=phare(\+|%20)bleu/)
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/#\/films\?dossier=1&tri=rating$/)
    await expect(field).toHaveValue('')

    await page.keyboard.press('Control+k')
    await expect(field).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/recherche/)
    await page.reload()
    await expect(page).toHaveTitle('Recherche - ZkPlayer')
  })

  test('unknown addresses lead home', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-unknown')
    await page.goto('/#/lecture')
    await expect(page).toHaveURL(/#\/$/)
    await page.goto('/#/nulle-part')
    await expect(page).toHaveURL(/#\/$/)
  })
})

test.describe('playback bar', () => {
  test('follows and controls VLC', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-play')
    await play(page, film('1'))
    const bar = page.getByRole('region', { name: 'Lecture en cours' })
    await expect(bar).toContainText('Film 1')
    await expect(bar.getByText('Lecture dans VLC')).toBeVisible()
    await bar.getByRole('button', { name: 'Avancer de 10 secondes' }).click()
    await bar.getByRole('button', { name: 'Mettre en pause' }).click()
    await expect(bar.getByText('En pause dans VLC')).toBeVisible()
    await expect(bar.getByText(/^0:1\d \/ 45:00$/)).toBeVisible()
    const position = bar.getByRole('slider', { name: 'Position dans la vidéo' })
    await position.focus()
    await page.keyboard.press('End')
    await expect(bar.getByText(/^45:00 \/ 45:00$/)).toBeVisible()
    await page.keyboard.press('Home')
    await expect(bar.getByText(/^0:00 \/ 45:00$/)).toBeVisible()
    await expectAccessible(page)
    await bar.getByRole('button', { name: 'Arrêter la lecture' }).click()
    await expect(bar).toBeHidden()
  })

  test('explains a channel that does not answer, and offers the next one', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-silent')
    app.vlc.setMode('stream-fails')
    await play(page, channel('1'), [{ id: '1', title: 'Chaîne 1' }, { id: '2', title: 'Chaîne 2' }])
    const bar = page.getByRole('region', { name: 'Lecture en cours' })
    await expect(bar.getByText('Cette chaîne ne répond pas')).toBeVisible()
    await expect(bar.getByRole('button', { name: 'Réessayer' })).toBeVisible()
    app.vlc.setMode('ok')
    await bar.getByRole('button', { name: 'Chaîne suivante' }).click()
    await expect(bar).toContainText('Chaîne 2')
    await expect(bar.getByText('Lecture dans VLC')).toBeVisible()
  })

  test('says when the position cannot be kept, and when VLC is missing', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-untracked')
    app.vlc.setMode('untracked')
    await play(page, film('1'))
    await expect(page.getByText('Lecture dans VLC. La position ne pourra pas être enregistrée.')).toBeVisible()
    app.vlc.setMode('missing')
    await play(page, film('2'))
    await expect(page.getByRole('link', { name: 'Télécharger VLC' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Lecture en cours' })).toContainText("VLC n'est pas installé")
  })
})

for (const viewport of SIZES) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    test('fits the window and is accessible', async ({ page, app }) => {
      await page.goto('/')
      await expect(pasteField(page)).toBeInViewport({ ratio: 1 })
      await expect(submit(page)).toBeInViewport({ ratio: 1 })
      await expectNoOverflow(page)
      await expectAccessible(page)

      const username = `demo-size-${viewport.width}`
      await pasteField(page).fill(link(app.provider.url, username))
      await page.keyboard.press('Enter')
      await expect(navigation(page)).toBeVisible()
      const box = (await navigation(page).boundingBox())!
      if (viewport.width < 640) expect(Math.round(box.y + box.height)).toBe(viewport.height)
      else expect(box.width).toBeLessThan(viewport.width < 1100 ? 80 : 240)

      await play(page, film('1'))
      const bar = page.getByRole('region', { name: 'Lecture en cours' })
      await expect(bar.getByText('Lecture dans VLC')).toBeVisible()
      for (const address of ['', 'tv', 'films', 'series', 'recherche?q=a', 'ma-liste/favoris', 'ma-liste/dossiers', 'ma-liste/historique', 'reglages']) {
        await page.goto(`/#/${address}`)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expectNoOverflow(page)
        await expectAccessible(page)
      }
      await accountMenu(page, username).click()
      await expect(page.getByRole('menuitem', { name: 'Quitter ZkPlayer' })).toBeInViewport({ ratio: 1 })
      await expectAccessible(page)
      await page.keyboard.press('Escape')

      // "Affichage agrandi"
      await page.evaluate(() => { document.documentElement.dataset.scale = 'large' })
      await expectNoOverflow(page)
      await expect(bar.getByRole('button', { name: 'Arrêter la lecture' })).toBeInViewport({ ratio: 1 })
    })
  })
}

test('the whole path works with the keyboard alone', async ({ page, app }) => {
  await page.goto('/')
  await expect(pasteField(page)).toBeFocused()
  /** Tab until the element has the focus, as a person would. */
  async function tabTo(name: string | RegExp, role: 'button' | 'link' | 'checkbox') {
    const target = page.getByRole(role, { name }).first()
    for (let press = 0; press < 25; press++) {
      if (await target.evaluate((element) => element === document.activeElement)) return
      await page.keyboard.press('Tab')
    }
    await expect(target).toBeFocused()
  }
  await tabTo("J'ai une adresse, un identifiant et un mot de passe", 'button')
  await page.keyboard.press('Enter')
  await page.keyboard.type(app.provider.url)
  await page.keyboard.press('Tab')
  await page.keyboard.type('demo-keyboard')
  await page.keyboard.press('Tab')
  await page.keyboard.type(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()

  await tabTo('Aller au contenu', 'link')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveURL(/#\/$/)
  await page.reload()
  await tabTo('Séries', 'link')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/series$/)
  await tabTo('demo-keyboard', 'button')
  await page.keyboard.press('Enter')
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(accountMenu(page, 'demo-keyboard')).toBeFocused()
})
