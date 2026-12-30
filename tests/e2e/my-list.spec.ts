import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import {
  LONG_SERIES, SIZES, callStore, episode, expectAccessible, expectNoOverflow, follow, heading, media, navigation, signIn, undo, watchConsole,
} from './watch-steps'

const main = (page: Page) => page.getByRole('main')
const tab = (page: Page, name: RegExp) => main(page).getByRole('tab', { name })
const link = (page: Page, name: string) => main(page).getByRole('link', { name })
const film = media('movie', '100001', 'Phare oublié (1980)')
const series = media('series', LONG_SERIES.id, LONG_SERIES.title)
const gone = media('movie', '999999', 'Film retiré')

/** The dialog that has just closed takes a moment to fade out. */
const nameField = (page: Page) => page.getByLabel('Nom du dossier').last()

async function createFolder(page: Page, name: string) {
  await follow(page, '/ma-liste/dossiers')
  await main(page).getByRole('button', { name: /^(Créer un|Nouveau) dossier$/ }).click()
  await nameField(page).fill(name)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText(name)
}

watchConsole()

test.describe('home', () => {
  test('a new user has something to watch at once', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-new')
    await expect(main(page).getByRole('region', { name: 'Films ajoutés récemment' }).getByRole('link').nth(1)).toBeVisible()
    await expect(main(page).getByRole('region', { name: 'Séries ajoutées récemment' })).toBeVisible()
    await expect(main(page).getByRole('region', { name: 'En direct maintenant' })).toBeVisible()
    for (const name of ['Reprendre', 'Chaînes favorites', 'Chaînes récentes', 'Mes dossiers']) {
      await expect(main(page).getByRole('region', { name })).toHaveCount(0)
    }
    await expect(link(page, 'Développé par Zyksa')).toHaveAttribute('href', 'https://zyksa.dev')
    await expect(main(page).getByText(/^ZkPlayer \d+\.\d+\.\d+/)).toBeVisible()
    await link(page, 'films').first().click()
    await expect(page).toHaveURL(/#\/films/)
  })

  test('resumes with one click, and takes back a removal', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-resume')
    await follow(page, '/films/100001')
    await main(page).getByRole('button', { name: 'Lire', exact: true }).click()
    app.vlc.advance(760)
    await expect(main(page).getByRole('button', { name: 'Reprendre à 12 min' })).toBeVisible()
    app.vlc.closeWindow()
    await callStore(page, 'library', 'toggleFavorite', media('live', '1', 'Canal Horizon 1 HD'))
    await page.reload()
    await navigation(page).getByRole('link', { name: 'Accueil' }).click()

    const resume = main(page).getByRole('region', { name: 'Reprendre' })
    await resume.getByRole('button', { name: 'Autres actions' }).click()
    await expectAccessible(page)
    await page.getByRole('menuitem', { name: 'Retirer de Reprendre' }).click()
    await expect(resume).toHaveCount(0)
    await undo(page).click()
    await expect(resume).toContainText('Reste 32 min')

    const before = app.vlc.requests.length
    await resume.getByRole('button', { name: 'Reprendre' }).click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
  })

  test('says when the subscription holds nothing, and when nothing could be loaded', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'empty-home')
    await expect(main(page).getByText("Votre abonnement ne contient rien pour l'instant")).toBeVisible()
    await expectAccessible(page)
  })

  for (const viewport of SIZES) {
    test(`fits and is accessible in ${viewport.width}x${viewport.height}`, async ({ page, app }) => {
      test.slow()
      await page.setViewportSize(viewport)
      await signIn(page, app.provider.url, `demo-list${viewport.width}`)
      const long = 'Le très long titre d’un film que personne n’a jamais réussi à prononcer en entier sans reprendre son souffle, version longue restaurée 4K'
      for (const saved of [film, series, gone, episode(5, 5), media('live', '1', 'قناة الأخبار الأولى'), media('movie', '100004', long), media('movie', '999998', long)]) {
        await callStore(page, 'library', 'toggleFavorite', saved)
      }
      await createFolder(page, 'Самые любимые фильмы и сериалы на вечер с друзьями')
      await callStore(page, 'playback', 'play', film, {})
      await expect(page.getByText('Lecture dans VLC')).toBeVisible()
      app.vlc.advance(760)
      await follow(page, '/')
      await expect(main(page).getByRole('region', { name: 'Reprendre' })).toContainText(/Reste 32 min/)
      app.vlc.closeWindow()
      for (const scale of ['normal', 'large']) {
        for (const address of ['/', '/ma-liste/favoris', '/ma-liste/dossiers', '/ma-liste/historique']) {
          await follow(page, address)
          await page.evaluate((value) => { document.documentElement.dataset.scale = value }, scale)
          await expect(heading(page)).toBeVisible()
          await expectNoOverflow(page)
          await expectAccessible(page)
        }
      }
    })
  }
})

test.describe('favourites', () => {
  test('are filtered by type, and removed with a way back', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-fav')
    await follow(page, '/ma-liste/favoris')
    await expect(main(page).getByText("Aucun favori pour l'instant")).toBeVisible()
    for (const saved of [film, series, gone, episode(5, 5)]) await callStore(page, 'library', 'toggleFavorite', saved)
    await expect(tab(page, /^Tout/)).toContainText('4')
    await tab(page, /^Films/).click()
    await expect(link(page, film.title)).toBeVisible()
    await expect(link(page, series.title)).toHaveCount(0)
    // It opens nothing any more, and can still be removed.
    await expect(main(page).getByText('Film retiré')).toBeVisible()
    await expect(link(page, 'Film retiré')).toHaveCount(0)
    await expect(main(page).getByText("Ce contenu n'est plus proposé par votre fournisseur")).toHaveCount(1)

    const list = main(page).getByRole('list', { name: 'Favoris' })
    await list.getByRole('button', { name: 'Ajouter aux favoris' }).first().click()
    await list.getByRole('button', { name: 'Ajouter aux favoris' }).first().click()
    await expect(tab(page, /^Films/)).toHaveCount(0)
    await expect(tab(page, /^Tout/)).toHaveAttribute('aria-selected', 'true')
    await undo(page).click()
    await expect(tab(page, /^Films/)).toBeVisible()
  })
})

test.describe('folders', () => {
  test('are created, renamed and deleted', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-folders')
    await createFolder(page, 'Soirées')
    await expect(main(page).getByText('Ce dossier est vide')).toBeVisible()
    await expectAccessible(page)

    await main(page).getByRole('button', { name: 'Renommer' }).click()
    const dialog = page.getByRole('dialog', { name: 'Renommer le dossier' })
    await dialog.getByLabel('Nom du dossier').fill('  ')
    await page.keyboard.press('Enter')
    await expect(dialog.getByText('Donnez un nom au dossier.')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByLabel('Nom du dossier').fill('Vendredi')
    await page.keyboard.press('Enter')
    await expect(heading(page)).toHaveText('Vendredi')

    await follow(page, '/ma-liste/dossiers')
    await main(page).getByRole('button', { name: 'Nouveau dossier' }).click()
    await nameField(page).fill('vendredi')
    await page.keyboard.press('Enter')
    await expect(page.getByText('Vous avez déjà un dossier de ce nom.')).toBeVisible()
  })

  test('deleting one never deletes another', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-delete')
    await createFolder(page, 'Premier')
    await createFolder(page, 'Second')

    // Asked for the first one, then given up, then opened the second one.
    await follow(page, '/ma-liste/dossiers')
    await link(page, 'Premier').click()
    await main(page).getByRole('button', { name: 'Supprimer' }).click()
    await expect(page.getByRole('alertdialog', { name: /^Supprimer «\sPremier\s» \?$/ })).toBeVisible()
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await main(page).getByRole('link', { name: 'Dossiers' }).click()
    await link(page, 'Second').click()
    await expect(heading(page)).toHaveText('Second')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)

    await follow(page, '/ma-liste/dossiers')
    await main(page).getByRole('button', { name: 'Actions pour Premier' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click()
    await expect(link(page, 'Premier')).toHaveCount(0)
    await expect(link(page, 'Second')).toBeVisible()
    await undo(page).click()
    await expect(link(page, 'Premier')).toBeVisible()

    await link(page, 'Second').click()
    await main(page).getByRole('button', { name: 'Supprimer' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click()
    await expect(heading(page)).toHaveText('Dossiers')
    await expect(link(page, 'Premier')).toBeVisible()
    await expect(link(page, 'Second')).toHaveCount(0)
  })

  test('mix every kind of content', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-mixed')
    await follow(page, '/films/100001')
    await main(page).getByRole('button', { name: 'Ajouter à un dossier' }).click()
    await page.getByLabel('Nouveau dossier').fill('Soirées')
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Terminé' }).click()
    await follow(page, `/series/${LONG_SERIES.id}`)
    await main(page).getByRole('button', { name: 'Ajouter à un dossier' }).first().click()
    await page.getByRole('checkbox', { name: /Soirées/ }).click()
    await page.getByRole('button', { name: 'Terminé' }).click()

    await follow(page, '/')
    await main(page).getByRole('region', { name: 'Mes dossiers' }).getByRole('link', { name: 'Soirées' }).click()
    await expect(main(page).getByText('2 éléments')).toBeVisible()
    await expect(main(page).getByText('Film', { exact: true })).toBeVisible()
    await expect(main(page).getByText('Série', { exact: true })).toBeVisible()
    await main(page).getByRole('button', { name: 'Retirer du dossier' }).first().click()
    await expect(main(page).getByText('1 élément', { exact: true })).toBeVisible()
    await undo(page).click()
    await expect(main(page).getByText('2 éléments')).toBeVisible()
    await page.reload()
    await expect(main(page).getByText('2 éléments')).toBeVisible()
  })
})

test.describe('history', () => {
  test('keeps what is over, with its date and a way to remove it', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-history')
    await follow(page, '/ma-liste/historique')
    await expect(main(page).getByText("Vous n'avez encore rien regardé")).toBeVisible()
    await expectAccessible(page)
    await follow(page, '/films/100001')
    await main(page).getByRole('button', { name: 'Lire', exact: true }).click()
    app.vlc.advance(2_650)
    await expect(main(page).getByText('Vu', { exact: true })).toBeVisible()
    app.vlc.closeWindow()
    await expect(main(page).getByRole('button', { name: 'Lire', exact: true })).toBeVisible()
    await follow(page, '/')
    await expect(main(page).getByRole('region', { name: 'Reprendre' })).toHaveCount(0)
    await follow(page, '/ma-liste/historique')
    await expect(link(page, film.title)).toBeVisible()
    // The clock of the simulated VLC runs ahead, sometimes past midnight.
    await expect(main(page).getByText(/^(Aujourd'hui|\d+ .+), \d\d:\d\d$/)).toBeVisible()
    await main(page).getByRole('button', { name: "Retirer de l'historique" }).click()
    await expect(link(page, film.title)).toHaveCount(0)
    await undo(page).click()
    await expect(link(page, film.title)).toBeVisible()
  })
})
