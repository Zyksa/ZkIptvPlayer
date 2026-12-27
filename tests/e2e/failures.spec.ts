import type { Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'
import { LONG_SERIES, callStore, expectAccessible, follow, heading, media, navigation, signIn } from './watch-steps'

const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('region', { name: 'Lecture en cours' })
const action = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true })
const pasteField = (page: Page) => page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
const film = media('movie', '100001', 'Phare oublié (1980)')

/** The search has results of every kind: no zero is right anywhere. */
const SCREENS = [
  '/', '/tv', '/films', '/films?dossier=2', '/series', '/recherche?q=or', '/ma-liste/favoris', '/ma-liste/dossiers', '/ma-liste/historique',
  `/films/${film.id}`, '/films/100007', `/series/${LONG_SERIES.id}`, '/reglages',
]

/** What only a programmer would write, a code included: "server_stopped", "TypeError", "HTTP 500". */
const TECHNICAL = /\b(errors?|failed|fetch|undefined|null|NaN|exception|timeout|HTTP|quota|status|server|unreachable|unknown|refused|JSON|invalid)\b|\[object|\w+Error\b|\b[a-z]+_[a-z_]+\b/i
/** What a list that is not known must not claim. The catalog of these tests holds something of everything. */
const EMPTY_CLAIM = /(^|\n)0(\n|$)|\b0\s(chaîne|film|série|résultat|épisode)|Aucun(e)?\s(chaîne|film|série|résultat|épisode)|ne contient rien|n'est (pas|plus) dans votre catalogue/

/** The page says something, in words that anyone understands, and claims nothing false. */
async function expectSensible(page: Page, where: string) {
  await expect(main(page).getByRole('heading', { level: 1 }), where).toHaveCount(1)
  await expect.poll(async () => (await main(page).innerText()).trim().length, `${where} is not blank`).toBeGreaterThan(20)
  const text = await page.locator('body').innerText()
  expect.soft(TECHNICAL.exec(text)?.[0], `${where}: technical words`).toBeUndefined()
  expect.soft(EMPTY_CLAIM.exec(text)?.[0], `${where}: said to be empty`).toBeUndefined()
}
async function visitAll(page: Page, screens = SCREENS) {
  for (const address of screens) {
    await follow(page, address)
    await expectSensible(page, address)
  }
}

test.beforeEach(({ page }) => {
  // These tests cause failures: the browser notes the requests, the application must not break.
  page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
})

test.describe('the provider', () => {
  test('goes out of reach during use: everything already there stays, the rest is explained', async ({ page, app }) => {
    test.slow()
    await signIn(page, app.provider.url, 'demo-cut-off')
    app.provider.setFailure('demo-cut-off', 'offline')
    await visitAll(page)

    await follow(page, `/films/${film.id}`)
    await expect(main(page).getByText('Impossible de charger le résumé')).toBeVisible()
    app.vlc.setMode('stream-fails')
    await action(page, 'Lire').click()
    await expect(bar(page).getByText('Cette vidéo ne répond pas')).toBeVisible()
    await expectSensible(page, 'a film that does not start')
    await expectAccessible(page)

    app.provider.setFailure('demo-cut-off', null)
    app.vlc.setMode('ok')
    await main(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(main(page).getByText('Inès Morel')).toBeVisible()
    await bar(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  })

  test('does not give the folders: the films are there, and the screen says what is missing, after a reload too', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'error500.get_vod_categories')
    await follow(page, '/films')
    const notice = main(page).getByText("Les dossiers des films n'ont pas pu être chargés.")
    await expect(notice).toBeVisible()
    await expect(main(page).getByRole('link', { name: /^Archipel de l'aube/ }).first()).toBeVisible()
    await page.reload()
    await expect(notice).toBeVisible()
    await expect(main(page).getByRole('button', { name: 'Réessayer' })).toBeVisible()
    // The folder of the address is neither shown nor said to be gone: it comes back with the others.
    await follow(page, '/films?dossier=3')
    await expect(notice).toBeVisible()
    await expect(main(page).getByText(/^6\s500 films$/)).toBeVisible()
    await expect(page.getByText("Ce dossier n'existe plus")).toHaveCount(0)
    await expect(page).toHaveURL(/dossier=3$/)
    await follow(page, '/series')
    await expect(main(page).getByRole('button', { name: /^Policier/ })).toBeVisible()
  })

  test('answers slowly: every screen says that it is loading, none says that it is empty', async ({ page, app }) => {
    test.setTimeout(120_000)
    await page.goto('/')
    await pasteField(page).fill(`${app.provider.url}/get.php?username=slow-screens&password=${PASSWORD}&type=m3u_plus`)
    await page.keyboard.press('Enter')
    await expect(navigation(page)).toBeVisible({ timeout: 20_000 })
    const films = navigation(page).getByRole('link', { name: 'Films' })
    // The lists take several times four seconds: the screens are visited without them.
    await visitAll(page, ['/', '/films', '/series', '/tv', `/films/${film.id}`, `/series/${LONG_SERIES.id}`])
    await expect(films).not.toContainText(/\d/)
    await follow(page, '/films')
    await expect(main(page).locator('[aria-busy="true"]').first()).toBeAttached()
    await expect(films).toContainText(/6\s500/, { timeout: 40_000 })
    await expect(main(page).getByRole('listitem').first()).toBeVisible()
    await follow(page, `/series/${LONG_SERIES.id}`)
    await expectSensible(page, 'a series being loaded')
    await expect(action(page, 'Lire S1 É1')).toBeVisible({ timeout: 15_000 })
  })

  // "Dossiers 0" would say that there is none.
  test('answers slowly: a search counts no folder before the first ones arrive', async ({ page, app }) => {
    await page.goto('/#/recherche?q=or')
    await pasteField(page).fill(`${app.provider.url}/get.php?username=slow-folders&password=${PASSWORD}&type=m3u_plus`)
    await page.keyboard.press('Enter')
    await expect(page.getByText('Votre catalogue se charge')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('tab', { name: /^Dossiers/ })).toHaveText('Dossiers')
  })
})

test('the local server stops during use, then comes back', async ({ page, app }) => {
  test.slow()
  await signIn(page, app.provider.url, 'demo-window-closed')
  await callStore(page, 'playback', 'play', film, {})
  await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()

  await app.stopServer()
  const banner = page.getByRole('alert').filter({ hasText: 'ZkPlayer est arrêté. Relancez-le depuis son icône.' })
  await expect(banner).toBeVisible({ timeout: 20_000 })
  await expect(bar(page)).toBeHidden()
  await expectAccessible(page)
  await visitAll(page)
  await follow(page, '/films/100007')
  await action(page, 'Lire').click()
  await expect(bar(page)).toContainText('ZkPlayer est arrêté. Relancez-le depuis son icône, puis réessayez.')
  await expectSensible(page, 'a film asked for meanwhile')

  await app.restartServer()
  await expect(banner).toBeHidden({ timeout: 20_000 })
  await bar(page).getByRole('button', { name: 'Réessayer' }).click()
  await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  await expect(navigation(page).getByRole('link', { name: 'Films' })).toContainText(/6\s500/)
  await expect(main(page).getByText('Inès Morel')).toBeVisible({ timeout: 10_000 })
})

test('the local server stops before the connection: the form says so and can be sent again', async ({ page, app }) => {
  await page.goto('/')
  await pasteField(page).fill(`${app.provider.url}/get.php?username=demo-not-started&password=${PASSWORD}&type=m3u_plus`)
  await app.stopServer()
  await page.keyboard.press('Enter')
  await expect(main(page).getByText('ZkPlayer est arrêté. Relancez-le depuis son icône, puis réessayez.')).toBeVisible()
  await expectSensible(page, 'the connection page')
  await expectAccessible(page)
  await app.restartServer()
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(navigation(page)).toBeVisible()
})

test.describe('VLC', () => {
  test('is missing: each kind of content says it, then starts once VLC is installed', async ({ page, app }) => {
    app.vlc.setMode('missing')
    await signIn(page, app.provider.url, 'demo-no-vlc')
    const banner = page.getByText("VLC n'est pas installé. ZkPlayer en a besoin pour lire vos vidéos.")
    await expect(banner).toBeVisible()
    await expectAccessible(page)

    const starts = [
      ['/tv', () => main(page).getByRole('list', { name: 'TV en direct' }).getByRole('button', { name: /^Canal Horizon/ }).first().click()],
      [`/films/${film.id}`, () => action(page, 'Lire').click()],
      [`/series/${LONG_SERIES.id}`, () => action(page, 'Lire S1 É1').click()],
    ] as const
    for (const [address, start] of starts) {
      await follow(page, address)
      await start()
      await expect(bar(page), address).toContainText("VLC n'est pas installé sur cet ordinateur.")
      await expectSensible(page, address)
      await expectAccessible(page)
      await bar(page).getByRole('button', { name: 'Fermer' }).click()
      await expect(bar(page)).toBeHidden()
    }

    await action(page, 'Lire S1 É1').click()
    await expect(bar(page)).toContainText("VLC n'est pas installé")
    app.vlc.setMode('ok')
    await page.getByRole('button', { name: 'Vérifier à nouveau' }).click()
    await expect(banner).toBeHidden()
    await bar(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  })

  test('does not open: the reason is given, and the next try works', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-vlc-broken')
    await follow(page, `/films/${film.id}`)
    app.vlc.setMode('launch-fails')
    await action(page, 'Lire').click()
    await expect(bar(page)).toContainText("VLC n'a pas pu s'ouvrir.")
    await expectSensible(page, 'VLC that does not open')
    app.vlc.setMode('ok')
    await bar(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  })
})

test.describe('the storage of the browser', () => {
  /** Really fills it, down to the last character. */
  const fill = (page: Page) => page.evaluate(() => {
    let filler = ''
    for (let size = 4_000_000; size >= 1; size = Math.floor(size / 2)) {
      for (;;) {
        try {
          localStorage.setItem('filler', filler + 'x'.repeat(size))
          filler += 'x'.repeat(size)
        } catch {
          break
        }
      }
    }
  })
  const FULL = 'Espace de stockage plein, vos derniers changements ne sont pas enregistrés.'

  test('is full: what is done still counts until the page is closed, and is saved once there is room', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-disk-full')
    await fill(page)
    await follow(page, `/films/${film.id}`)
    await action(page, 'Ajouter aux favoris').click()
    await expect(page.getByText(FULL)).toBeVisible()
    await expectAccessible(page)
    await action(page, 'Lire').click()
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    app.vlc.advance(760)
    await expect(action(page, 'Reprendre à 12 min')).toBeVisible()
    await bar(page).getByRole('button', { name: 'Arrêter la lecture' }).click()
    await visitAll(page)
    await follow(page, '/ma-liste/favoris')
    await expect(main(page).getByRole('link', { name: film.title })).toBeVisible()

    await page.evaluate(() => localStorage.removeItem('filler'))
    await follow(page, `/series/${LONG_SERIES.id}`)
    await action(page, 'Ajouter aux favoris').first().click()
    await page.reload()
    await follow(page, '/ma-liste/favoris')
    for (const title of [film.title, LONG_SERIES.title]) await expect(main(page).getByRole('link', { name: title })).toBeVisible()
    await follow(page, `/films/${film.id}`)
    await expect(action(page, 'Reprendre à 12 min')).toBeVisible()
  })

  test('is full before the first connection: the application can still be used', async ({ page, app }) => {
    await page.goto('/logo.svg')
    await fill(page)
    await signIn(page, app.provider.url, 'demo-full-before')
    await expect(page.getByText(FULL)).toBeVisible()
    await visitAll(page)
    await follow(page, `/films/${film.id}`)
    await action(page, 'Lire').click()
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  })

  test('has no room for the catalog: it is said, and the catalog comes back at each opening', async ({ page, app, context }) => {
    const browser = await context.newCDPSession(page)
    await browser.send('Storage.overrideQuotaForOrigin', { origin: app.url, quotaSize: 1_000 })
    await signIn(page, app.provider.url, 'demo-small-disk')
    const message = page.getByText('Espace de stockage plein, votre catalogue sera téléchargé à chaque ouverture.')
    await expect(message).toBeVisible()
    await expectAccessible(page)
    await visitAll(page)
    const downloads = () => app.provider.requests.filter(({ username, action: asked }) => username === 'demo-small-disk' && asked === 'get_vod_streams').length
    expect(downloads()).toBe(1)

    await page.reload()
    await follow(page, '/films')
    await expect(heading(page)).toHaveText('Films')
    await expect(navigation(page).getByRole('link', { name: 'Films' })).toContainText(/6\s500/, { timeout: 15_000 })
    expect(downloads()).toBe(2)
  })
})
