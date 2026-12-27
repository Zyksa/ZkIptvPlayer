import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { SIZES, answer, expectAccessible, expectNoOverflow, navigation, scrollTop, signIn, watchPage } from './catalog-helpers'

test.beforeEach(({ page }) => watchPage(page))

const list = (page: Page, name: string) => page.getByRole('main').getByRole('list', { name, exact: true })
const cards = (page: Page, name = 'Films') => list(page, name).getByRole('listitem')
const folders = (page: Page) => page.getByRole('navigation', { name: 'Dossiers' })
const sortButton = (page: Page) => page.getByRole('button', { name: /^Trier/ })

/** Cards entirely visible, under the bar and above the bottom of the page. */
function wholeCards(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('main')!
    const top = document.querySelector('.catalog-bar')!.getBoundingClientRect().bottom
    const { bottom } = main.getBoundingClientRect()
    return [...document.querySelectorAll('.catalog-list .media-cell')].filter((cell) => {
      const box = cell.getBoundingClientRect()
      return box.height > 0 && box.top >= top && box.bottom <= bottom
    }).length
  })
}

for (const { viewport, films } of [{ viewport: SIZES[0], films: 12 }, { viewport: SIZES[1], films: 6 }, { viewport: SIZES[2], films: 2 }]) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    test(`shows ${films} whole films, fits the window and is accessible`, async ({ page, app }) => {
      await signIn(page, app.provider.url, `demo-size-${viewport.width}`, '/#/films')
      await expect(cards(page).first()).toBeVisible()
      expect(await wholeCards(page)).toBeGreaterThanOrEqual(films)

      for (const address of ['films', 'films?dossier=9', 'tv', 'series']) {
        await page.goto(`/#/${address}`)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await page.getByRole('button', { name: 'Afficher en liste' }).click()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await page.getByRole('button', { name: 'Afficher en grille' }).click()
      }
      await sortButton(page).click()
      await expect(page.getByRole('menuitemradio', { name: 'Nom A-Z' })).toBeFocused()
      await expectAccessible(page)
      await page.keyboard.press('Escape')

      // "Affichage agrandi"
      await page.evaluate(() => { document.documentElement.dataset.scale = 'large' })
      await expectNoOverflow(page)
      await expect(page.getByRole('button', { name: 'Afficher en liste' })).toBeInViewport({ ratio: 1 })
    })
  })
}

test('folder and sort order live in the address, and each kind keeps its order', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-sort')
  await navigation(page).getByRole('link', { name: 'Films' }).click()
  await expect(page.locator('.catalog-bar')).toContainText(/6\s500/)
  await page.getByRole('main').hover()
  await page.mouse.wheel(0, 3_000)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(1_000)

  await folders(page).getByRole('button', { name: /^Comédie/ }).click()
  await expect(page).toHaveURL(/#\/films\?dossier=3$/)
  await expect(page.locator('.catalog-bar')).toContainText(/Comédie\s*650/)
  expect(await scrollTop(page)).toBe(0)

  await sortButton(page).click()
  await page.getByRole('menuitemradio', { name: 'Note' }).click()
  await expect(page).toHaveURL(/#\/films\?dossier=3&tri=rating$/)
  await expect.poll(async () => {
    const notes = (await cards(page).allTextContents()).map((card) => Number(/Note (\d+(?:,\d)?)/.exec(card)?.[1].replace(',', '.') ?? 0))
    return notes.length > 6 && notes[0] > 9 && notes.every((note, i) => i === 0 || note <= notes[i - 1])
  }).toBe(true)
  await page.reload()
  await expect(page.locator('.catalog-bar')).toContainText(/Comédie\s*650/)
  await expect(sortButton(page)).toContainText('Note')

  await navigation(page).getByRole('link', { name: 'TV en direct' }).click()
  await expect(sortButton(page)).toContainText('Nom A-Z')
  await sortButton(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText(['Nom A-Z', 'Nom Z-A', 'Ajouts récents'])
  await page.keyboard.press('Escape')
  await navigation(page).getByRole('link', { name: 'Films' }).click()
  await expect(page).toHaveURL(/#\/films\?dossier=3$/)
  await expect(sortButton(page)).toContainText('Note')
})

test('coming back from a film gives the same place, in both layouts', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-place', '/#/films')
  await expect(cards(page).first()).toBeVisible()
  await page.getByRole('main').hover()
  await page.mouse.wheel(0, 20_000)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(15_000)
  const firstVisible = () => page.evaluate(() => {
    const line = document.querySelector('.catalog-bar')!.getBoundingClientRect().bottom
    return [...document.querySelectorAll('.catalog-list .media-cell')].find((cell) => cell.getBoundingClientRect().bottom > line + 20)?.getAttribute('data-index')
  })
  const [place, first] = [await scrollTop(page), await firstVisible()]

  await page.locator(`.catalog-list [data-index="${Number(first) + 7}"]`).getByRole('link').click()
  await expect(page).toHaveURL(/#\/films\/\d+$/)
  await page.getByRole('button', { name: 'Retour', exact: true }).click()
  await expect(page).toHaveURL(/#\/films$/)
  await expect.poll(() => scrollTop(page)).toBe(place)

  await page.getByRole('button', { name: 'Afficher en liste' }).click()
  await expect(page.locator(`.catalog-list [data-index="${first}"]`)).toBeInViewport({ ratio: 1 })
  await navigation(page).getByRole('link', { name: 'Séries' }).click()
  await expect(page.getByRole('button', { name: 'Afficher en grille' })).toBeVisible()
  await expect.poll(() => scrollTop(page)).toBe(0)
})

test('a channel starts with one click, and the next one follows the list on screen', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-channels', '/#/tv?dossier=2')
  await page.getByRole('button', { name: 'Afficher en liste' }).click()
  const rows = cards(page, 'TV en direct')
  await expect(rows.first()).toContainText('En ce moment')
  await expect(rows.first()).toContainText('Ensuite')
  const names = (await rows.locator('.media-main').allTextContents()).map((name) => name.trim())
  await rows.nth(1).getByRole('button', { name: names[1], exact: true }).click()
  const bar = page.getByRole('region', { name: 'Lecture en cours' })
  await expect(bar).toContainText(names[1])
  await expect(bar.getByText('Lecture dans VLC')).toBeVisible()
  await bar.getByRole('button', { name: 'Chaîne suivante' }).click()
  await expect(bar).toContainText(names[2])
})

test.describe('states', () => {
  test('skeletons while the first download lasts, never a zero', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'slow.get_vod_streams-a', '/#/films')
    await expect(page.locator('.media-skeletons')).toBeVisible()
    await expect(page.getByRole('main')).not.toContainText('0')
    await expectAccessible(page)
    await expect(page.locator('.catalog-bar')).toContainText(/6\s500/, { timeout: 15_000 })
  })

  test('an empty folder and an empty catalog each say what to do', async ({ page, app }) => {
    await answer(page, 'get_vod_categories', [{ category_id: '1', category_name: 'Nouveautés' }, { category_id: '77', category_name: 'Bientôt' }])
    await signIn(page, app.provider.url, 'demo-hollow', '/#/films')
    await folders(page).getByRole('button', { name: /^Bientôt/ }).click()
    await expect(page.getByText('Ce dossier est vide')).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('button', { name: 'Voir tous les films' }).click()
    await expect(page).toHaveURL(/#\/films$/)
    await expect(cards(page).first()).toBeVisible()

    await signInAgain(page, app.provider.url, 'empty-a')
    await page.goto('/#/series')
    await expect(page.getByText('Aucune série dans votre abonnement')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Actualiser le catalogue' })).toBeVisible()
  })

  test('hiding every folder says how to bring them back', async ({ page, app }) => {
    await answer(page, 'get_vod_categories', [{ category_id: '1', category_name: 'Nouveautés' }])
    await answer(page, 'get_vod_streams', [{ stream_id: 5, name: 'Le Phare', category_id: '1' }])
    await signIn(page, app.provider.url, 'demo-hidden', '/#/films')
    await expect(cards(page)).toHaveCount(1)
    await folders(page).getByRole('button', { name: /^Nouveautés/ }).hover()
    await folders(page).getByRole('button', { name: 'Masquer Nouveautés' }).click()
    await expect(page.getByText('Tous vos dossiers sont masqués')).toBeVisible()
    await expectAccessible(page)
  })

  test('a failed section explains itself and can be asked again', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'error500.get_vod_streams-a', '/#/films')
    const message = page.getByRole('alert').filter({ hasText: 'Impossible de charger les films' })
    await expect(message).toBeVisible()
    await expectAccessible(page)
    // The others are there.
    await expect(navigation(page).getByRole('link', { name: 'TV en direct' })).toContainText(/3\s200/)
    await answer(page, 'get_vod_streams', [{ stream_id: 5, name: 'Le Phare', category_id: '1' }])
    await message.getByRole('button', { name: 'Réessayer' }).click()
    await expect(cards(page)).toHaveCount(1)
  })

  test('updating without a connection keeps the films, with their date', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-kept', '/#/films?dossier=2')
    await expect(page.locator('.catalog-bar')).toContainText('650')
    const update = async () => {
      await page.getByRole('button', { name: 'demo-kept' }).and(page.locator('[aria-haspopup="menu"]')).click()
      await page.getByRole('menuitem', { name: 'Actualiser le catalogue' }).click()
    }
    app.provider.setFailure('demo-kept', 'offline')
    await update()
    await expect(page.getByText(/Serveur injoignable\. Catalogue du/)).toBeVisible()
    await expect(page.locator('.catalog-bar')).toContainText('650')
    await expect(cards(page).first()).toBeVisible()
    await folders(page).getByRole('button', { name: /^Tous/ }).click()
    await expect(page.locator('.catalog-bar')).toContainText(/6\s500/)
    app.provider.setFailure('demo-kept', null)

    // Only the films fail: the shell has nothing to say, this screen does.
    await page.route('**/api/fetch', (route) => (route.request().postData()!.includes('get_vod_streams') ? route.fulfill({ status: 502, json: { error: 'http' } }) : route.fallback()))
    await update()
    await expect(page.getByText(/L'actualisation des films a échoué\. Liste du/)).toBeVisible()
    await expect(cards(page).first()).toBeVisible()
    await expectAccessible(page)
  })

  test('a folder removed by the provider leads back to all the films', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-gone', '/#/films?dossier=3&tri=recent')
    await expect(page.locator('.catalog-bar')).toContainText('Comédie')
    await answer(page, 'get_vod_categories', [{ category_id: '1', category_name: 'Nouveautés' }])
    await page.getByRole('button', { name: 'demo-gone' }).and(page.locator('[aria-haspopup="menu"]')).click()
    await page.getByRole('menuitem', { name: 'Actualiser le catalogue' }).click()
    await expect(page.getByText("Ce dossier n'existe plus. Voici tous les films.")).toBeVisible()
    await expect(page).toHaveURL(/#\/films\?tri=recent$/)
    await expect(page.locator('.catalog-bar')).toContainText(/6\s500/)
  })
})

async function signInAgain(page: Page, server: string, username: string) {
  await page.evaluate(() => localStorage.clear())
  await page.goto('about:blank')
  await signIn(page, server, username)
}

test.describe('on a phone', () => {
  test.use({ viewport: SIZES[2] })

  test('folders open in a dialog', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-phone', '/#/films')
    await page.getByRole('button', { name: /^Dossier/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Dossiers' })
    await expectAccessible(page)
    await dialog.getByRole('button', { name: /^Drame/ }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/dossier=4$/)
    await expect(page.getByRole('button', { name: /^Dossier : Drame/ })).toBeFocused()
  })
})

test('everything can be done with the keyboard', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-keys', '/#/films')
  await expect(cards(page).first()).toBeVisible()
  await page.getByRole('main').focus()
  // Sort, layout, "Tous", folders, films: one stop each.
  await page.keyboard.press('Tab')
  await expect(sortButton(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/tri=name_desc$/)
  await expect(sortButton(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Afficher en liste' })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/dossier=2&tri=name_desc$/)
  await expect(folders(page).getByRole('button', { name: /^Action/ })).toBeFocused()
  await page.keyboard.press('Tab') // "Masquer Action"
  await page.keyboard.press('Tab')
  await expect(cards(page).first().getByRole('link')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/films\/\d+$/)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/dossier=2&tri=name_desc$/)
})
