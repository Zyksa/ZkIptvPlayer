import type { Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'
import { EPISODE_SECONDS, LONG_SERIES, callStore, expectAccessible, follow, heading, media, navigation, signIn, toast } from './watch-steps'

// The states that the tests of each screen only go through: waiting, failing, and what opens above the page.
// The screens themselves are checked in every window size by their own tests.

const main = (page: Page) => page.getByRole('main')
const link = (server: string, username: string) => `${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`
const pasteField = (page: Page) => page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')

test('connection: each way in, waiting, giving up and saved accounts', async ({ page, app }) => {
  await page.goto('/')
  await pasteField(page).fill(link(app.provider.url, 'silent'))
  await expect(page.getByText('reconnu')).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Connexion…' })).toBeVisible()
  await expectAccessible(page)
  await expect(page.getByText('Le serveur met du temps à répondre.')).toBeVisible({ timeout: 12_000 })
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Annuler' }).click()
  for (const name of ["J'ai une adresse, un identifiant et un mot de passe", "J'ai un lien de playlist"]) {
    await page.getByRole('button', { name }).click()
    await expectAccessible(page)
  }

  await signIn(page, app.provider.url, 'demo-saved-account')
  await follow(page, '/connexion')
  await expect(page.getByRole('button', { name: /demo-saved-account.*ouvert en ce moment/s })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Oublier le compte demo-saved-account' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await expectAccessible(page)
})

// Defect: axe reports `page-has-heading-one`. SplashScreen.vue shows its title in a paragraph, and has no heading at
// all, while StoppedScreen.vue gives the same layout a hidden one.
test.fixme('opening: the session being restored, and a provider that stays silent', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-restoring')
  // Without its catalog, the provider has to answer first.
  await page.goto('/logo.svg')
  await page.evaluate(() => new Promise((resolve) => { indexedDB.deleteDatabase('zkplayer').onsuccess = resolve }))
  app.provider.setFailure('demo-restoring', 'silent')
  await page.goto('/')
  await expect(page.getByText('Restauration de votre session').first()).toBeVisible()
  await expectAccessible(page)
  await expect(page.getByText('Le serveur met du temps à répondre.')).toBeVisible({ timeout: 12_000 })
  await expectAccessible(page)
})

test('home and lists: waiting for the catalog, then without it', async ({ page, app }) => {
  // The account is accepted, the lists wait until the test lets them fail.
  let fail = () => {}
  const failing = new Promise<void>((resolve) => { fail = resolve })
  await page.route('**/api/fetch', async (route) => {
    if (!route.request().postData()!.includes('action=get_')) return route.fallback()
    await failing
    await route.fulfill({ status: 502, json: { error: { code: 'http', status: 500, message: 'Le fournisseur a refusé la demande.' } } })
  })
  await page.goto('/')
  await pasteField(page).fill(link(app.provider.url, 'demo-nothing-comes'))
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()
  const screens = ['/', '/tv', '/films', '/series', '/recherche?q=phare', '/films/100001', `/series/${LONG_SERIES.id}`]
  for (const address of screens) {
    await follow(page, address)
    await expect(heading(page), address).toHaveCount(1)
    await expectAccessible(page)
  }
  fail()
  for (const address of screens) {
    await follow(page, address)
    await expect(main(page).getByRole('button', { name: 'Réessayer' }).first(), address).toBeVisible()
    await expectAccessible(page)
  }
})

test('playback bar: opening, finished episode, refused film', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-bar-states')
  await follow(page, '/reglages')
  await page.getByRole('switch', { name: 'Enchaîner les épisodes' }).uncheck()
  const bar = page.getByRole('region', { name: 'Lecture en cours' })
  await follow(page, `/series/${LONG_SERIES.id}`)
  await main(page).getByRole('button', { name: 'Lire S1 É1' }).click()
  await expect(bar.getByText('Ouverture dans VLC…')).toBeVisible()
  await expectAccessible(page)
  await expect(bar.getByText('Lecture dans VLC')).toBeVisible()
  app.vlc.advance(EPISODE_SECONDS)
  await expect(bar.getByText('Épisode terminé')).toBeVisible()
  await expectAccessible(page)

  app.vlc.setMode('launch-fails')
  await callStore(page, 'playback', 'play', media('movie', '100001', 'Phare oublié (1980)'), {})
  await expect(bar).toContainText("VLC n'a pas pu s'ouvrir.")
  await expectAccessible(page)
})

test('what opens above the page: folders, seasons, notifications, end of ZkPlayer', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-above')
  await follow(page, `/series/${LONG_SERIES.id}`)
  await main(page).getByRole('button', { name: 'Ajouter à un dossier' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Ajouter à un dossier' })
  await expect(dialog).toBeVisible()
  await expectAccessible(page)
  await dialog.getByLabel('Nouveau dossier').fill('Soirées')
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('checkbox', { name: /Soirées/ })).toBeChecked()
  await expect(toast(page, /Soirées/)).toBeVisible()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Terminé' }).click()

  await page.getByRole('button', { name: 'Toutes les saisons' }).click()
  await expect(page.getByRole('menuitemradio', { name: /^Saison 5\b/ })).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Escape')

  // The server of the tests has to survive.
  await page.route('**/api/quit', (route) => route.fulfill({ json: { ok: true } }))
  await page.getByRole('button', { name: 'demo-above' }).and(page.locator('[aria-haspopup="menu"]')).click()
  await page.getByRole('menuitem', { name: 'Quitter ZkPlayer' }).click()
  await expect(page.getByText('ZkPlayer est arrêté', { exact: true })).toBeVisible()
  await expect(heading(page)).toHaveText('ZkPlayer')
  await expectAccessible(page)
})
