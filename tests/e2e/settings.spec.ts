import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { AccountData, SavedMedia } from '../../src/contracts'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'

const link = (server: string, username: string, password = PASSWORD) => `${server}/get.php?username=${username}&password=${password}&type=m3u_plus`
const pasteField = (page: Page) => page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
const mainNavigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' })
const names = (page: Page) => page.getByRole('navigation', { name: 'Sections des réglages' })
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const bar = (page: Page) => page.getByRole('region', { name: 'Lecture en cours' })

async function signIn(page: Page, server: string, username: string) {
  await page.goto('/#/connexion')
  await pasteField(page).fill(link(server, username))
  await page.keyboard.press('Enter')
  await expect(mainNavigation(page)).toBeVisible()
}
async function openSettings(page: Page, server: string, username: string) {
  await signIn(page, server, username)
  await page.goto('/#/reglages')
  await expect(page.getByRole('heading', { level: 1, name: 'Réglages' })).toBeVisible()
  await expect(section(page, 'Compte')).toContainText('Actualisé le')
}

// These act as the other screens would, whatever they look like.
interface Stores {
  playback: { play(media: unknown): Promise<void> }
  library: { toggleFavorite(media: unknown): unknown; createFolder(name: string): { id: string }; toggleInFolder(id: string, media: unknown): unknown }
  history: { recordProgress(media: unknown, position: number, duration: number): void }
  catalog: { sections: Record<string, { data: { items: { id: string; epgId?: string; poster?: string }[] } | null }> }
}
interface VueContainer extends Element {
  __vue_app__: { config: { globalProperties: { $pinia: { _s: Map<keyof Stores, never> } } } }
}
function withStores<T, A>(page: Page, run: (stores: Stores, argument: A) => T, argument: A): Promise<Awaited<T>> {
  return page.evaluate(([code, given]) => {
    const { _s } = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia
    return (0, eval)(`(${code})`)(Object.fromEntries(_s), given)
  }, [run.toString(), argument] as const)
}
const play = (page: Page, media: SavedMedia) => withStores(page, ({ playback }, asked) => { void playback.play(asked) }, media)

const film = (id: string, poster?: string): SavedMedia => ({ key: `movie:${id}`, kind: 'movie', id, title: `Film ${id}`, ...(poster ? { poster } : {}) })
/** First episode of the long series of the fake provider. */
const EPISODE: SavedMedia = {
  key: 'episode:100002:1000020001', kind: 'episode', id: '1000020001', title: 'Épisode 1',
  seriesId: '100002', seriesTitle: 'Longue série', season: 1, episode: 1,
}

const stored = (page: Page) => page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
async function savedData(page: Page): Promise<AccountData> {
  const text = await page.evaluate(() => {
    const { accounts, activeId } = JSON.parse(localStorage.getItem('zkplayer.accounts')!) as { accounts: unknown[]; activeId: string }
    return accounts.length > 0 ? localStorage.getItem(`zkplayer.data.${activeId}`) : null
  })
  return JSON.parse(text ?? '{"favorites":[],"folders":[],"history":[]}') as AccountData
}

async function expectAccessible(page: Page) {
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
  // A progress bar without an end is never finished.
  await page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([])
}
async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => {
    const main = document.querySelector('main')!
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, main.scrollWidth - main.clientWidth)
  })).toBeLessThanOrEqual(0)
}

test.beforeEach(async ({ page }) => {
  const secret = new RegExp(PASSWORD)
  page.on('console', (message) => {
    expect.soft(message.text(), 'console').not.toMatch(secret)
    // The browser itself notes the answers of a broken provider, and the posters missing from the home page.
    if (/^Failed to load resource: .* (502|504) /.test(message.text()) || message.location().url.includes('/images/')) return
    expect.soft(['error', 'warning'].includes(message.type()) ? message.text() : '', 'console').toBe('')
  })
  page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
})

test.describe('playback', () => {
  test('without chaining, VLC receives a single episode', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-chain')
    await play(page, EPISODE)
    await expect.poll(() => app.vlc.requests.at(-1)?.queue.length).toBeGreaterThan(1)
    await page.getByRole('switch', { name: 'Enchaîner les épisodes' }).uncheck()
    await bar(page).getByRole('button', { name: 'Arrêter la lecture' }).click()
    const before = app.vlc.requests.length
    await play(page, EPISODE)
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
    expect(app.vlc.requests.at(-1)!.queue).toHaveLength(1)

    await page.reload()
    await expect(page.getByRole('switch', { name: 'Enchaîner les épisodes' })).not.toBeChecked()
  })

  test('the reserve, the decoding and the step reach VLC and the playback bar', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-options')
    await play(page, film('1'))
    await expect.poll(() => app.vlc.requests.at(-1)?.options).toEqual({ hardwareDecoding: true, networkCachingMs: 1_500 })
    await expect(bar(page).getByRole('button', { name: 'Avancer de 10 secondes' })).toBeVisible()

    await page.getByLabel('Réserve de lecture').selectOption('Très longue')
    await page.getByRole('switch', { name: 'Décodage matériel' }).uncheck()
    await expect(page.getByText("S'applique à la prochaine ouverture de VLC.")).toBeVisible()
    await page.getByLabel('Avancer ou reculer de').selectOption('30 secondes')
    await expect(bar(page).getByRole('button', { name: 'Avancer de 30 secondes' })).toBeVisible()
    await play(page, film('2'))
    await expect.poll(() => app.vlc.requests.at(-1)?.options).toEqual({ hardwareDecoding: false, networkCachingMs: 10_000 })
  })
})

test.describe('display', () => {
  test('enlarges everything at once, and stays so', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-large')
    const size = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
    expect(await size()).toBe('16px')
    await page.getByRole('switch', { name: 'Affichage agrandi' }).check()
    expect(await size()).toBe('20px')
    await page.reload()
    await expect(page.getByRole('switch', { name: 'Affichage agrandi' })).toBeChecked()
    expect(await size()).toBe('20px')
  })

  test('without the guide, nothing is asked about the programmes', async ({ page, app }) => {
    let asked = 0
    page.on('request', (request) => { if (request.postData()?.includes('get_short_epg')) asked += 1 })
    const setGuide = async (shown: boolean) => {
      await page.goto('/#/reglages')
      await page.getByRole('switch', { name: 'Programme TV' }).setChecked(shown)
      await mainNavigation(page).getByRole('link', { name: 'TV en direct' }).click()
      await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible()
    }
    await openSettings(page, app.provider.url, 'demo-guide')
    await setGuide(false)
    // Longer than the pause left before asking, so that a list being scrolled asks for nothing.
    await page.waitForTimeout(1_000)
    expect(asked).toBe(0)
    await setGuide(true)
    await expect.poll(() => asked).toBeGreaterThan(0)
  })
})

test.describe('connection', () => {
  test('a new address or password keeps the favourites', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-edit')
    await withStores(page, ({ library }, media) => { library.toggleFavorite(media) }, film('1'))
    const accountId = await page.evaluate(() => (JSON.parse(localStorage.getItem('zkplayer.accounts')!) as { activeId: string }).activeId)

    const opener = page.getByRole('button', { name: 'Modifier la connexion' })
    await opener.click()
    const dialog = page.getByRole('dialog', { name: 'Modifier la connexion' })
    await expect(dialog.getByLabel('Adresse du serveur')).toHaveValue(app.provider.url)
    await expectAccessible(page)
    await dialog.getByLabel('Mot de passe', { exact: true }).fill('faux')
    await page.keyboard.press('Enter')
    await expect(dialog.getByLabel('Mot de passe', { exact: true })).toBeFocused()
    await expect(dialog.getByLabel('Mot de passe', { exact: true })).toHaveAccessibleDescription(/Identifiant ou mot de passe incorrect\./)
    await expectAccessible(page)

    // The error belongs to the form: nothing is left of it on the screen, and the account still works.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(opener).toBeFocused()
    await expect(page.getByText('Identifiant ou mot de passe incorrect.')).toBeHidden()
    await expect(section(page, 'Compte')).toContainText('Actif')

    // Another login, in a whole link pasted as the server: still the same account here.
    await opener.click()
    await dialog.getByLabel('Adresse du serveur').fill(link(app.provider.url.replace('127.0.0.1', 'localhost'), 'demo-edited'))
    await expect(dialog.getByLabel('Identifiant')).toHaveValue('demo-edited')
    await dialog.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByText('Connexion modifiée')).toBeVisible()
    await expect(section(page, 'Compte')).toContainText('demo-edited')
    await expect(section(page, 'Compte')).toContainText('localhost')
    await expect(section(page, 'Compte')).toContainText('Actualisé le')
    expect((await savedData(page)).favorites).toMatchObject([{ key: 'movie:1' }])
    const { accounts, activeId } = await page.evaluate(() => JSON.parse(localStorage.getItem('zkplayer.accounts')!) as { accounts: unknown[]; activeId: string })
    expect(accounts).toHaveLength(1)
    expect(activeId).toBe(accountId)
  })

  test('a silent server can be given up', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-wait')
    await page.getByRole('button', { name: 'Modifier la connexion' }).click()
    await page.getByLabel('Identifiant').fill('silent')
    await page.getByRole('button', { name: 'Enregistrer' }).click()
    await expect(page.getByRole('button', { name: 'Vérification…' })).toBeVisible()
    await expect(page.getByText('Le serveur met du temps à répondre.')).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Annuler' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(section(page, 'Compte')).toContainText('demo-wait')
    await page.getByRole('button', { name: 'Modifier la connexion' }).click()
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-wait')
    await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeVisible()
  })

  test('a playlist shows its origin, and has no guide', async ({ page, app }) => {
    await page.goto('/')
    await page.getByRole('button', { name: "J'ai un lien de playlist" }).click()
    await page.getByLabel('Adresse de la playlist').fill(`${app.provider.url}/playlist/demo.m3u?token=t1`)
    await page.keyboard.press('Enter')
    await expect(mainNavigation(page)).toBeVisible()
    await page.goto('/#/reglages')
    await expect(section(page, 'Compte')).toContainText(new RegExp(`Origine de la playlist\\s*${app.provider.url.replace('http://', '')}`))
    await expect(section(page, 'Compte')).toContainText(/Playlist reçue\s*Le \d+/)
    await expect(section(page, 'Compte')).not.toContainText('Expiration')
    await expect(page.getByRole('switch', { name: 'Programme TV' })).toBeHidden()

    await page.getByRole('button', { name: 'Modifier la connexion' }).click()
    await page.getByLabel('Nom de la playlist').fill('Salon')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Connexion modifiée')).toBeVisible()
    await expect(section(page, 'Compte')).toContainText('Salon')
  })

  test('a provider that stopped answering is explained here too', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-lost')
    app.provider.setFailure('demo-lost', 'offline')
    await page.getByRole('button', { name: 'Actualiser le catalogue' }).click()
    await expect(section(page, 'Compte').getByText('Serveur injoignable.')).toBeVisible()
    await expectAccessible(page)
    app.provider.setFailure('demo-lost', null)
    await section(page, 'Compte').getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByText('Catalogue actualisé')).toBeVisible()
    await expect(page.getByText('Serveur injoignable.')).toBeHidden()
  })

  test('the password can be taken back from the disk, even offline', async ({ page, app, context }) => {
    await openSettings(page, app.provider.url, 'demo-remember')
    const stay = page.getByRole('switch', { name: 'Rester connecté sur cet ordinateur' })
    await expect(page.getByText('Votre mot de passe est enregistré dans ce navigateur, en clair.')).toBeVisible()
    await withStores(page, ({ library }, media) => { library.toggleFavorite(media) }, film('7'))
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain(PASSWORD)

    app.provider.setFailure('demo-remember', 'offline')
    await stay.uncheck()
    await expect(page.getByText("Votre mot de passe n'est pas enregistré.")).toBeVisible()
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(PASSWORD)
    app.provider.setFailure('demo-remember', null)
    const other = await context.newPage()
    await other.goto('/')
    await expect(other.getByRole('button', { name: /demo-remember.*mot de passe à saisir/s })).toBeVisible()
    await other.close()

    await stay.check()
    expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain(PASSWORD)
    await page.reload()
    await expect(stay).toBeChecked()
    expect(await stored(page)).toContain('movie:7')
  })
})

test.describe('accounts', () => {
  test('changes, adds and removes', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-first')
    await page.getByRole('link', { name: 'Ajouter un compte' }).click()
    await expect(page).toHaveURL(/#\/connexion$/)
    await openSettings(page, app.provider.url, 'demo-second')
    const accounts = section(page, 'Vos comptes')
    await expect(accounts.getByRole('button', { name: /demo-second.*ouvert en ce moment/s })).toBeVisible()
    await accounts.getByRole('button', { name: /^\S*\s*demo-first/ }).click()
    await expect(page).toHaveURL(/#\/$/)
    await page.goto('/#/reglages')
    await expect(section(page, 'Compte').getByRole('definition').first()).toHaveText('Actif')
    await expect(accounts.getByRole('button', { name: /demo-first.*ouvert en ce moment/s })).toBeVisible()

    await page.getByRole('button', { name: 'Oublier le compte demo-second' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeFocused()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Oublier ce compte' }).click()
    await expect(accounts).toBeHidden()
    expect(await stored(page)).not.toContain('demo-second')
  })

  test('opening an account that does not answer can be cancelled', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-quiet')
    await openSettings(page, app.provider.url, 'demo-loud')
    app.provider.setFailure('demo-quiet', 'silent')
    await page.evaluate(async () => {
      for (const { name } of await indexedDB.databases()) {
        const database = await new Promise<IDBDatabase>((resolve) => {
          const request = indexedDB.open(name!)
          request.onsuccess = () => resolve(request.result)
        })
        await new Promise((resolve) => {
          const transaction = database.transaction(database.objectStoreNames, 'readwrite')
          transaction.oncomplete = resolve
          for (const store of database.objectStoreNames) transaction.objectStore(store).clear()
        })
        database.close()
      }
    })
    await section(page, 'Vos comptes').getByRole('button', { name: /^\S*\s*demo-quiet/ }).click()
    await expect(page.getByText('Ouverture du compte demo-quiet').first()).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('main').getByRole('button', { name: 'Annuler' }).click()
    await expect(page).toHaveURL(/#\/connexion$/)
    await expect(page.getByLabel('Identifiant')).toHaveValue('demo-quiet')
  })
})

test.describe('data', () => {
  test('exports without anything private, erases, then restores', async ({ page, app }) => {
    const username = 'demo-export'
    await openSettings(page, app.provider.url, username)
    await withStores(page, ({ library, history, catalog }) => {
      const [first, second] = catalog.sections.movie.data!.items.filter(({ poster }) => poster)
      const save = ({ id, poster }: { id: string; poster?: string }) => ({ key: `movie:${id}`, kind: 'movie', id, title: `Film ${id}`, poster })
      library.toggleFavorite(save(first))
      const folder = library.createFolder('Soirée')
      library.toggleInFolder(folder.id, save(second))
      history.recordProgress(save(second), 600, 6_000)
    }, null)
    const before = await savedData(page)
    expect(before.favorites[0].poster).toContain(new URL(app.provider.url).host)

    const downloading = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Exporter mes données' }).click()
    const download = await downloading
    expect(download.suggestedFilename()).toMatch(/^zkplayer-\d{4}-\d{2}-\d{2}\.json$/)
    const file = await readFile(await download.path(), 'utf8')
    for (const secret of [PASSWORD, username, new URL(app.provider.url).host, '127.0.0.1']) expect(file).not.toContain(secret)
    expect(file).toContain('Soirée')

    await page.getByRole('button', { name: 'Se déconnecter et effacer mes données' }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog.getByRole('checkbox', { name: 'Effacer aussi mes données' })).toBeChecked()
    await dialog.getByRole('button', { name: 'Se déconnecter et effacer mes données' }).click()
    await expect(page).toHaveURL(/#\/connexion$/)
    expect(await stored(page)).not.toContain('Soirée')

    await openSettings(page, app.provider.url, username)
    await page.locator('input[type="file"]').setInputFiles({ name: 'zkplayer.json', mimeType: 'application/json', buffer: Buffer.from(file) })
    await expect(page.getByText('Données importées. Vous avez maintenant 1 favori et 1 dossier.')).toBeVisible()
    const after = await savedData(page)
    // Pictures included, although the file does not hold their address.
    expect(after.favorites).toEqual(before.favorites)
    expect(after.folders).toEqual(before.folders)
    expect(after.history).toEqual(before.history)
  })

  test('refuses a file that is not an export, and changes nothing', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-import')
    await withStores(page, ({ library }, media) => { library.toggleFavorite(media) }, film('3'))
    const before = await savedData(page)
    const choosing = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Importer mes données' }).click()
    await (await choosing).setFiles({ name: 'photo.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"autre"') })
    await expect(page.getByRole('alert').filter({ hasText: "Ce fichier n'est pas un export de ZkPlayer, ou il est abîmé. Rien n'a été modifié." })).toBeVisible()
    await expectAccessible(page)
    expect(await savedData(page)).toEqual(before)
  })

  test('clears the history, and gives it back', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-history')
    const clear = page.getByRole('button', { name: "Effacer l'historique" })
    await expect(clear).toBeDisabled()
    await withStores(page, ({ history }, media) => { history.recordProgress(media, 600, 6_000) }, film('4'))
    await clear.click()
    await expect(page.getByText('Votre historique est vide.')).toBeVisible()
    expect((await savedData(page)).history).toEqual([])
    await page.getByRole('button', { name: 'Annuler' }).click()
    await expect(clear).toBeEnabled()
    expect((await savedData(page)).history).toMatchObject([{ key: 'movie:4', position: 600 }])
  })
})

test.describe('updates, diagnostic and exit', () => {
  test('says when a new version exists, and asks nothing once the automatic check is off', async ({ page, app }) => {
    let asked = 0
    let latestVersion: string | null = '9.1.0'
    await page.route('**/api/info', (route) => {
      asked += 1
      return route.fulfill({ json: { version: '2.0.3', latestVersion, releaseUrl: 'https://github.com/Zyksa/ZkIptvPlayer/releases/tag/v9.1.0' } })
    })
    await openSettings(page, app.provider.url, 'demo-update')
    const updates = section(page, 'Mises à jour')
    await expect(updates.getByText('ZkPlayer 2.0.3')).toBeVisible()
    await expect(updates.getByText('La version 9.1.0 est disponible.')).toBeVisible()
    await expect(updates.getByRole('link', { name: 'Voir la nouvelle version' })).toHaveAttribute('href', /releases\/tag\/v9\.1\.0$/)

    await updates.getByRole('switch', { name: 'Vérifier automatiquement' }).uncheck()
    await expect(page.getByText('Nouvelle version disponible')).toBeHidden()
    await page.waitForLoadState('networkidle')
    asked = 0
    await page.reload()
    await expect(updates.getByText('Pas encore vérifié')).toBeVisible()
    await page.waitForTimeout(500)
    expect(asked).toBe(0)

    latestVersion = '2.0.3'
    await updates.getByRole('button', { name: 'Vérifier maintenant' }).click()
    await expect(updates.getByText('Vous avez la dernière version.')).toBeVisible()
    latestVersion = null
    await updates.getByRole('button', { name: 'Vérifier maintenant' }).click()
    await expect(updates.getByText('La vérification a échoué. Réessayez dans quelques minutes.')).toBeVisible()
  })

  test('copies real values and nothing private', async ({ page, app, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    app.vlc.setMode('missing')
    await openSettings(page, app.provider.url, 'demo-diagnostic')
    const diagnostic = section(page, 'Diagnostic')
    await expect(diagnostic).toContainText(/VLC\s*Introuvable/)
    await expect(diagnostic.getByRole('link', { name: 'Télécharger VLC' })).toBeVisible()
    app.vlc.setMode('ok')
    await diagnostic.getByRole('button', { name: 'Vérifier VLC' }).click()
    await expect(diagnostic).toContainText('Prêt, version 3.0.24')

    await diagnostic.getByRole('button', { name: 'Copier le diagnostic' }).click()
    await expect(page.getByText('Diagnostic copié')).toBeVisible()
    const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\s/g, ' ')
    expect(text).toContain('VLC : Prêt, version 3.0.24')
    expect(text).toContain('3 200 chaînes, 6 500 films, 1 800 séries')
    for (const secret of [PASSWORD, 'demo-diagnostic', new URL(app.provider.url).host, '127.0.0.1']) expect(text).not.toContain(secret)
  })

  test('stops ZkPlayer, after a warning when something is playing', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-stop')
    let stopped = 0
    // The server of the tests has to survive.
    await page.route('**/api/quit', (route) => {
      stopped += 1
      return route.fulfill({ json: { ok: true } })
    })
    await play(page, film('5'))
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    const quit = section(page, 'Quitter').getByRole('button', { name: 'Quitter ZkPlayer' })
    await quit.click()
    const dialog = page.getByRole('alertdialog', { name: 'Quitter pendant la lecture ?' })
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Annuler' }).click()
    expect(stopped).toBe(0)
    await quit.click()
    await dialog.getByRole('button', { name: 'Quitter ZkPlayer' }).click()
    await expect(page.getByText('ZkPlayer est arrêté', { exact: true })).toBeVisible()
    expect(stopped).toBe(1)
  })
})

test.describe('finding a setting', () => {
  for (const viewport of [{ width: 1366, height: 768 }, { width: 900, height: 600 }, { width: 360, height: 740 }]) {
    test(`${viewport.width} px: each name leads to its section`, async ({ page, app }) => {
      await page.setViewportSize(viewport)
      await signIn(page, app.provider.url, 'demo-un-autre-compte-avec-un-nom-vraiment-tres-long')
      await openSettings(page, app.provider.url, `demo-size-${viewport.width}`)
      for (const scale of ['normal', 'large']) {
        await page.evaluate((next) => {
          if (next === 'large') document.documentElement.dataset.scale = next
        }, scale)
        for (const name of ['Compte', 'Lecture', 'Affichage', 'Données', 'Mises à jour', 'Diagnostic', 'Quitter']) {
          const button = names(page).getByRole('button', { name, exact: true })
          await button.click()
          await expect(button).toHaveAttribute('aria-current', 'true')
          await expect(names(page).locator('[aria-current]')).toHaveCount(1)
          await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeFocused()
          await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeInViewport({ ratio: 1 })
          await expect(button).toBeInViewport({ ratio: 1 })
        }
        await expectNoOverflow(page)
        await expectAccessible(page)
      }
    })
  }

  test('the current name follows the scroll, and the keyboard is enough', async ({ page, app }) => {
    await openSettings(page, app.provider.url, 'demo-scroll')
    await page.getByRole('main').hover()
    await page.mouse.wheel(0, 700)
    await expect(names(page).getByRole('button', { name: 'Compte' })).not.toHaveAttribute('aria-current')
    await page.mouse.wheel(0, 9_000)
    await expect(names(page).getByRole('button', { name: 'Quitter' })).toHaveAttribute('aria-current', 'true')

    await names(page).getByRole('button', { name: 'Lecture' }).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    const chain = page.getByRole('switch', { name: 'Enchaîner les épisodes' })
    await expect(chain).toBeFocused()
    await page.keyboard.press('Space')
    await expect(chain).not.toBeChecked()
  })
})

test('on the desktop, only what exists there is shown', async ({ page, app }) => {
  const calls: string[] = []
  await page.exposeFunction('callRust', async (command: string, args: { url?: string }) => {
    calls.push(command)
    if (command === 'fetch_provider') {
      const answer = await fetch(args.url!)
      return answer.ok ? { value: [...new Uint8Array(await answer.arrayBuffer())] } : { error: { code: 'http', status: answer.status } }
    }
    if (command === 'get_ffmpeg_status') return { value: { available: true, version: '7.1', phase: 'done', downloadedBytes: 0, totalBytes: 0, error: null } }
    if (command === 'plugin:updater|check') return { value: { rid: 1, currentVersion: '2.0.0', version: '9.2.0', body: '', rawJson: {} } }
    return { value: null }
  })
  await page.addInitScript(() => {
    const { callRust } = window as unknown as { callRust(command: string, args: unknown): Promise<{ value?: unknown; error?: unknown }> }
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: () => 1,
        unregisterCallback: () => undefined,
        async invoke(command: string, args: unknown) {
          const { value, error } = await callRust(command, args)
          if (error) throw error
          return value
        },
      },
      __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
    })
  })
  await signIn(page, app.provider.url, 'empty-desktop')
  await page.goto('/#/reglages')
  await expect(section(page, 'Diagnostic')).toContainText(/FFmpeg\s*Prêt, version 7\.1/)
  await expect(section(page, 'Diagnostic')).toContainText('application de bureau')
  await expect(page.getByText('Votre mot de passe est enregistré sur cet ordinateur, en clair.')).toBeVisible()
  await expect(names(page).getByRole('button', { name: 'Quitter' })).toHaveCount(0)
  await expect(page.getByRole('main')).not.toContainText('VLC')
  await section(page, 'Mises à jour').getByRole('button', { name: 'Vérifier maintenant' }).click()
  await expect(section(page, 'Mises à jour')).toContainText('La version 9.2.0 est disponible.')
  expect(calls).toContain('plugin:updater|check')
})
