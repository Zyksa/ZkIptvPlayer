import type { Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'
import { EPISODE_SECONDS, LONG_SERIES, episode, expectOnScreen, navigation, watchConsole } from './watch-steps'

const RESUME = 'Reprendre S1 É3 à 12 min'
/** 12:10. The clock of the simulated VLC keeps running, and may reach 13:00 without changing the label. */
const STOPPED_AT = 730

const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('region', { name: 'Lecture en cours' })
const action = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true })
const row = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(`^${name}, `) })
const seriesLink = (page: Page) => main(page).getByRole('link', { name: LONG_SERIES.title })
const goTo = (page: Page, name: string) => navigation(page).getByRole('link', { name }).click()

watchConsole()

test('from the message of the provider to the right episode, after everything was closed', async ({ page, app }) => {
  test.slow()

  await test.step('signs in with the message of the provider', async () => {
    await page.goto('/')
    await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
      .fill(`Bonjour, voici vos accès\nServeur : ${app.provider.url}\nIdentifiant : demo-journey\nMot de passe : ${PASSWORD}`)
    await page.keyboard.press('Enter')
    await expect(page).toHaveTitle('Accueil - ZkPlayer')
  })

  await test.step('finds a series and keeps it', async () => {
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('serie sans fin')
    await seriesLink(page).click()
    await action(page, 'Ajouter aux favoris').first().click()
  })

  const orders = app.vlc.requests.length
  await test.step('watches three episodes in a row, without touching anything', async () => {
    await action(page, 'Lire S1 É1').click()
    await expect(bar(page)).toContainText('S1 É1')
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    app.vlc.advance(EPISODE_SECONDS)
    await expect(bar(page)).toContainText('S1 É2')
    app.vlc.advance(EPISODE_SECONDS)
    await expect(bar(page)).toContainText('S1 É3')
    // VLC goes from one to the next by itself.
    expect(app.vlc.requests).toHaveLength(orders + 1)
  })

  await test.step('closes VLC, then reloads before the page has noticed', async () => {
    app.vlc.advance(STOPPED_AT)
    app.vlc.closeWindow()
    await page.reload()
    await expect(action(page, RESUME)).toBeVisible()
    await expect(bar(page)).toBeHidden()
    for (const seen of ['S1 É1', 'S1 É2']) await expect(row(page, seen)).toHaveAccessibleDescription(/Vu/)
    await expect(row(page, 'S1 É3')).toHaveAccessibleDescription(/Dernier épisode lu/)
  })

  await test.step('closes ZkPlayer and starts it again', async () => {
    await page.goto('about:blank')
    await app.stopServer()
    await app.restartServer()
    await page.goto('/')
    await expect(page).toHaveTitle('Accueil - ZkPlayer')
  })

  /** Starts it from where the person is, then stops it before the position has really moved. */
  async function expectResume(start: () => Promise<void>, from: string) {
    const before = app.vlc.requests.length
    await start()
    await expect.poll(() => app.vlc.requests.length, from).toBe(before + 1)
    const { queue, startAt } = app.vlc.requests[before]
    expect(queue[0].key, from).toBe(episode(1, 3).key)
    expect(startAt, from).toBeGreaterThanOrEqual(STOPPED_AT)
    expect(startAt, from).toBeLessThan(780)
    await bar(page).getByRole('button', { name: 'Arrêter la lecture' }).click()
    await expect(bar(page)).toBeHidden()
  }
  async function expectResumePage(from: string) {
    await expectOnScreen(action(page, RESUME))
    await expectOnScreen(row(page, 'S1 É3'))
    await expectResume(() => action(page, RESUME).click(), from)
  }

  await test.step('finds the episode again from everywhere', async () => {
    const resume = main(page).getByRole('region', { name: 'Reprendre' })
    await expect(resume).toContainText('S1 É3')
    await expect(resume).toContainText(/Reste 3[23] min/)
    await expectResume(() => resume.getByRole('button', { name: 'Reprendre' }).click(), 'home')
    await seriesLink(page).click()
    await expectResumePage('card of the home page')

    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('serie sans fin')
    await seriesLink(page).click()
    await expectResumePage('search')

    await goTo(page, 'Séries')
    await seriesLink(page).click()
    await expectResumePage('list of series')

    await goTo(page, 'Ma liste')
    await seriesLink(page).click()
    await expectResumePage('favourites')

    await goTo(page, 'Ma liste')
    await main(page).getByRole('link', { name: 'Historique' }).click()
    await seriesLink(page).click()
    await expectResumePage('history')
  })
})
