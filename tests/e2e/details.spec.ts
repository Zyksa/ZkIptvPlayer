import type { Page } from '@playwright/test'
import { openFakeDesktop } from '../fixtures/fake-tauri'
import { expect, test } from './fixtures'
import {
  EPISODE_SECONDS, LONG_SERIES, SIZES, callStore, episode, expectAccessible, expectNoOverflow, expectOnScreen, follow, heading, media,
  navigation, signIn, watchConsole,
} from './watch-steps'

const main = (page: Page) => page.getByRole('main')
const season = (page: Page, number: number) => page.getByRole('tab', { name: `Saison ${number}`, exact: true })
const row = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(`^${name}, `) })
const action = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true })
const openLongSeries = (page: Page, query = '') => follow(page, `/series/${LONG_SERIES.id}${query}`)

/** Watches an episode, then closes VLC. */
async function watchEpisode(page: Page, app: { vlc: { advance(seconds: number): void; closeWindow(): void } }, media: ReturnType<typeof episode>, seconds: number, label: string) {
  await openLongSeries(page)
  await callStore(page, 'playback', 'play', media, {})
  await expect(page.getByRole('region', { name: /lecture/i })).toContainText('Lecture dans VLC')
  app.vlc.advance(seconds)
  await expect(action(page, label)).toBeVisible()
  app.vlc.closeWindow()
}

watchConsole()

test.describe('series page', () => {
  test('opens on the last episode, whatever leads to it', async ({ page, app }) => {
    test.slow()
    await signIn(page, app.provider.url, 'demo-paths')
    await openLongSeries(page)
    await expect(action(page, 'Lire S1 É1')).toBeVisible()
    await expect(season(page, 1)).toHaveAttribute('aria-selected', 'true')

    // A favourite and a folder, before anything is played.
    await action(page, 'Ajouter aux favoris').first().click()
    await action(page, 'Ajouter à un dossier').first().click()
    await page.getByLabel('Nouveau dossier').fill('Soirées')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Terminé' }).click()

    await page.getByRole('button', { name: 'Toutes les saisons' }).click()
    await page.getByRole('menuitemradio', { name: /^Saison 5\b/ }).click()
    await expect(season(page, 5)).toHaveAttribute('aria-selected', 'true')
    await row(page, 'S5 É5').click()
    app.vlc.advance(760)
    // The page stays open while the episode plays, and follows it.
    await expect(action(page, 'Reprendre S5 É5 à 12 min')).toBeVisible()
    app.vlc.closeWindow()

    async function expectRightPlace() {
      await expect(page).toHaveURL(new RegExp(`#/series/${LONG_SERIES.id}$`))
      await expect(heading(page)).toHaveText(LONG_SERIES.title)
      await expectOnScreen(action(page, 'Reprendre S5 É5 à 12 min'))
      await expect(season(page, 5)).toHaveAttribute('aria-selected', 'true')
      await expectOnScreen(row(page, 'S5 É5'))
      await expect(row(page, 'S5 É5')).toHaveAccessibleDescription(/Dernier épisode lu/)
    }

    await navigation(page).getByRole('link', { name: 'Accueil' }).click()
    const resume = main(page).getByRole('region', { name: 'Reprendre' })
    await expect(resume).toContainText('S5 É5')
    await expect(resume).toContainText('Reste 32 min')
    await resume.getByRole('button', { name: 'Autres actions' }).click()
    await page.getByRole('menuitem', { name: 'Voir la fiche' }).click()
    await expectRightPlace()

    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('serie sans fin')
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expectRightPlace()

    await navigation(page).getByRole('link', { name: 'Séries' }).click()
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expectRightPlace()

    await navigation(page).getByRole('link', { name: 'Ma liste' }).click()
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expectRightPlace()

    await navigation(page).getByRole('link', { name: 'Ma liste' }).click()
    await main(page).getByRole('link', { name: 'Dossiers' }).click()
    await main(page).getByRole('link', { name: 'Soirées' }).click()
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expectRightPlace()

    await navigation(page).getByRole('link', { name: 'Ma liste' }).click()
    await main(page).getByRole('link', { name: 'Historique' }).click()
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expectRightPlace()

    await page.reload()
    await expectRightPlace()

    const before = app.vlc.requests.length
    await action(page, 'Reprendre S5 É5 à 12 min').click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
    const request = app.vlc.requests[before]
    expect(request.queue[0].key).toBe(episode(5, 5).key)
  })

  test('goes on after an episode, a season and the whole series', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-next')
    await watchEpisode(page, app, episode(5, 5), EPISODE_SECONDS + 2, 'Lire S5 É6')
    await page.reload()
    await expectOnScreen(action(page, 'Lire S5 É6'))
    await expectOnScreen(row(page, 'S5 É6'))
    // Nobody has seen that one yet.
    await expect(main(page).getByText('Dernier épisode lu')).toHaveCount(0)
    await expect(row(page, 'S5 É5')).toHaveAccessibleDescription(/Vu/)

    await watchEpisode(page, app, episode(5, 50), EPISODE_SECONDS + 2, 'Lire S6 É1')
    await page.reload()
    await expect(season(page, 6)).toHaveAttribute('aria-selected', 'true')
    await expectOnScreen(row(page, 'S6 É1'))

    await watchEpisode(page, app, episode(20, 49), 630, 'Reprendre S20 É49 à 10 min')
    await page.reload()
    await expect(season(page, 20)).toHaveAttribute('aria-selected', 'true')
    await expectOnScreen(season(page, 20))
    await expectOnScreen(row(page, 'S20 É49'))
    await expectOnScreen(action(page, 'Reprendre S20 É49 à 10 min'))

    await watchEpisode(page, app, episode(20, 50), EPISODE_SECONDS + 2, 'Revoir S1 É1')
    await page.reload()
    await expect(action(page, 'Revoir S1 É1')).toBeVisible()
    await expect(main(page).getByText('Vous avez vu le dernier épisode.')).toBeVisible()
    await expect(season(page, 1)).toHaveAttribute('aria-selected', 'true')
  })

  test('a season chosen by the user wins, and "Retour" gives it back', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-season')
    await watchEpisode(page, app, episode(5, 5), 760, 'Reprendre S5 É5 à 12 min')
    await openLongSeries(page, '?saison=2')
    await expect(season(page, 2)).toHaveAttribute('aria-selected', 'true')
    await expect(action(page, 'Reprendre S5 É5 à 12 min')).toBeVisible()
    await page.reload()
    await expect(season(page, 2)).toHaveAttribute('aria-selected', 'true')

    await season(page, 3).click()
    await expect(page).toHaveURL(/saison=3$/)
    await expect(row(page, 'S3 É1')).toBeVisible()
    await main(page).getByRole('heading', { level: 1 }).hover()
    await page.mouse.wheel(0, 900)
    await expect(row(page, 'S3 É1')).not.toBeInViewport()
    const scroll = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].map(({ scrollTop }) => scrollTop)))
    await expect.poll(scroll).toBeGreaterThan(500)
    // The wheel keeps moving for a moment.
    await page.waitForTimeout(300)
    const left = await scroll()
    await navigation(page).getByRole('link', { name: 'Films' }).click()
    await expect(page).toHaveURL(/#\/films/)
    await page.goBack()
    await expect(season(page, 3)).toHaveAttribute('aria-selected', 'true')
    await expect.poll(scroll).toBe(left)

    // A season that does not exist is the same as none.
    await openLongSeries(page, '?saison=99')
    await expect(season(page, 5)).toHaveAttribute('aria-selected', 'true')
  })

  test('a favourite episode opens its series on that episode', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-episode')
    await watchEpisode(page, app, episode(2, 3), 760, 'Reprendre S2 É3 à 12 min')
    await callStore(page, 'library', 'toggleFavorite', episode(4, 30))
    await follow(page, '/ma-liste/favoris')
    await main(page).getByRole('link', { name: LONG_SERIES.title }).click()
    await expect(season(page, 4)).toHaveAttribute('aria-selected', 'true')
    await expectOnScreen(row(page, 'S4 É30'))
    await expect(action(page, 'Reprendre S2 É3 à 12 min')).toBeVisible()
  })

  test('a slow answer never shows under another title', async ({ page, app }) => {
    const before = app.vlc.requests.length
    await signIn(page, app.provider.url, 'slow.get_series_info')
    await follow(page, '/series/100004')
    await expect(heading(page)).toContainText('Les Chroniques')
    const first = await heading(page).textContent()
    await openLongSeries(page)
    await expect(heading(page)).toHaveText(LONG_SERIES.title)
    // Three more seconds than the first answer takes.
    await expect(action(page, 'Lire S1 É1')).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1_500)
    await expect(heading(page)).toHaveText(LONG_SERIES.title)
    await expect(main(page)).not.toContainText(first!)
    await expect(season(page, 3)).toBeVisible()
    expect(app.vlc.requests.length).toBe(before)
  })

  test('says what failed, and tries again', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-retry')
    app.provider.setFailure('demo-retry', 'error500')
    await openLongSeries(page)
    await expect(heading(page)).toHaveText(LONG_SERIES.title)
    await expect(main(page).getByText('Impossible de charger les épisodes')).toBeVisible()
    await expectAccessible(page)
    app.provider.setFailure('demo-retry', null)
    await main(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(action(page, 'Lire S1 É1')).toBeVisible()
  })

  test('says so when its part of the catalog never came', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'error500.get_series', 2)
    await expect(main(page).getByText('Impossible de charger les séries')).toBeVisible()
    await expectAccessible(page)
    await openLongSeries(page)
    await expect(main(page).getByText('Impossible de charger cette série')).toBeVisible()
    await expect(heading(page)).toHaveText('Série')
    await expectAccessible(page)
    const attempts = () => app.provider.requests.filter(({ username, action }) => username === 'error500.get_series' && action === 'get_series').length
    const before = attempts()
    await main(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect.poll(attempts).toBeGreaterThan(before)
    await expect(main(page).getByRole('button', { name: 'Réessayer' })).toBeVisible()
  })

  test('tells a removed series from an unknown one', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-gone')
    await callStore(page, 'library', 'toggleFavorite', media('series', '999999', 'Disparue'))
    await follow(page, '/ma-liste/favoris')
    await expect(main(page)).toContainText("Ce contenu n'est plus proposé par votre fournisseur")
    await follow(page, '/series/999999')
    await expect(heading(page)).toHaveText('Disparue')
    await expect(main(page)).toContainText("Ce contenu n'est plus proposé par votre fournisseur.")
    await expect(action(page, 'Retirer des favoris').or(action(page, 'Ajouter aux favoris'))).toBeVisible()
    await expectAccessible(page)
    await follow(page, '/series/888888')
    await expect(main(page)).toContainText("Cette série n'est pas dans votre catalogue")
    await main(page).getByRole('link', { name: 'Voir toutes les séries' }).click()
    await expect(page).toHaveURL(/#\/series$/)
  })

  test('reads the episodes of a playlist', async ({ page, app }) => {
    await page.goto('/')
    await page.getByRole('button', { name: "J'ai un lien de playlist" }).click()
    await page.getByLabel('Adresse de la playlist').fill(`${app.provider.url}/playlist/demo.m3u?token=t1`)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(navigation(page)).toBeVisible()
    // Nothing is dated in a playlist: what is at its end counts as recent, and this one is at the start.
    await expect(main(page).getByRole('region', { name: 'Séries ajoutées récemment' })).toBeVisible()
    await page.getByRole('searchbox').fill('les marées')
    await main(page).getByRole('link', { name: 'Les Marées' }).click()
    await expect(action(page, 'Lire S1 É1')).toBeVisible()
    await expect(row(page, 'S1 É2')).toBeVisible()
    await page.reload()
    await action(page, 'Lire S1 É1').click()
    app.vlc.advance(760)
    await expect(action(page, 'Reprendre S1 É1 à 12 min')).toBeVisible()
    await expectAccessible(page)
  })

  for (const viewport of SIZES) {
    test(`fits and is accessible in ${viewport.width}x${viewport.height}`, async ({ page, app }) => {
      await page.setViewportSize(viewport)
      await signIn(page, app.provider.url, `demo-size${viewport.width}`)
      await watchEpisode(page, app, episode(12, 31), 760, 'Reprendre S12 É31 à 12 min')
      await page.reload()
      await expectOnScreen(action(page, 'Reprendre S12 É31 à 12 min'))
      // The button and its episode, on a phone too.
      await expectOnScreen(main(page).getByText('Reste 32 min').first())
      if (viewport.width > 640) await expectOnScreen(row(page, 'S12 É31'))
      await expectNoOverflow(page)
      await expectAccessible(page)
      await page.evaluate(() => { document.documentElement.dataset.scale = 'large' })
      await expectNoOverflow(page)
      await expectAccessible(page)
      await follow(page, '/films/100001')
      await expect(main(page).getByText('Inès Morel')).toBeVisible()
      await expectNoOverflow(page)
      await expectAccessible(page)
    })
  }

  test('has followed playback when the player of the desktop application is closed', async ({ page, app }) => {
    await openFakeDesktop(page)
    await signIn(page, app.provider.url, 'demo-desktop')
    await openLongSeries(page, '?saison=5')
    await callStore(page, 'playback', 'play', episode(5, 50), {})
    const player = page.getByRole('group', { name: 'Commandes de lecture' })
    await expect(player).toBeVisible()
    await expect.poll(() => page.evaluate(() => (document.querySelector('video')?.currentTime ?? 0) > 0)).toBe(true)
    await callStore(page, 'playback', 'playNext')
    await expect(heading(page)).toHaveText(/S6 É1|Série sans fin/)
    await page.waitForTimeout(1_500)
    await page.goBack()
    await expect(player).toHaveCount(0)
    await expect(action(page, 'Lire S6 É1')).toBeVisible()
    await expect(season(page, 6)).toHaveAttribute('aria-selected', 'true')
    await expectOnScreen(row(page, 'S6 É1'))
  })

  test('works with the keyboard alone', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-keys')
    await openLongSeries(page)
    await action(page, 'Lire S1 É1').focus()
    await season(page, 1).focus()
    await page.keyboard.press('ArrowRight')
    await expect(season(page, 2)).toHaveAttribute('aria-selected', 'true')
    await expect(season(page, 2)).toBeFocused()
    await row(page, 'S2 É1').focus()
    await page.keyboard.press('ArrowDown')
    await expect(row(page, 'S2 É2')).toBeFocused()
    await page.keyboard.press('Enter')
    app.vlc.advance(760)
    await expect(action(page, 'Reprendre S2 É2 à 12 min')).toBeVisible()
  })
})

test.describe('film page', () => {
  test('starts, resumes and starts again', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-film')
    await follow(page, '/films/100001')
    await expect(heading(page)).toHaveText('Phare oublié (1980)')
    await expect(main(page).getByText('Inès Morel')).toBeVisible()
    await action(page, 'Lire').click()
    app.vlc.advance(760)
    await expect(action(page, 'Reprendre à 12 min')).toBeVisible()
    await expect(main(page).getByText('Reste 32 min')).toBeVisible()
    app.vlc.closeWindow()
    await navigation(page).getByRole('link', { name: 'Accueil' }).click()
    await expect(main(page).getByRole('region', { name: 'Reprendre' })).toContainText('Reste 32 min')
    await page.goBack()
    // Asked again too soon, it would be taken for a double click.
    await page.waitForTimeout(2_000)
    const before = app.vlc.requests.length
    await action(page, 'Depuis le début').click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
  })

  test('stays usable when the summary fails', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-summary')
    app.provider.setFailure('demo-summary', 'error500')
    await follow(page, '/films/100001')
    await expect(main(page).getByText('Impossible de charger le résumé')).toBeVisible()
    await expect(action(page, 'Lire')).toBeEnabled()
    app.provider.setFailure('demo-summary', null)
    await main(page).getByRole('button', { name: 'Réessayer' }).click()
    await expect(main(page).getByText('Inès Morel')).toBeVisible()
    await follow(page, '/films/100003')
    await expect(main(page).getByText('Aucun résumé disponible.')).toBeVisible()
    await expect(action(page, 'Lire')).toBeEnabled()
  })
})
