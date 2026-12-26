import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { SIZES, answer, expectAccessible, expectNoOverflow, navigation, scrollTop, searchField, signIn, watchPage } from './catalog-helpers'

test.beforeEach(({ page }) => watchPage(page))

const results = (page: Page) => page.locator('[data-search-results]')
const tab = (page: Page, name: RegExp) => page.getByRole('tab', { name })
/** First card of the page, whatever its kind. */
const first = (page: Page) => results(page).locator('[data-index="0"]').first()
const film = (id: number, name: string) => ({ stream_id: id, name, category_id: '1', container_extension: 'mkv' })

async function search(page: Page, text: string) {
  await searchField(page).fill(text)
  await expect.poll(() => new URLSearchParams(page.url().split('?')[1]).get('q')).toBe(text)
}

test('finds what was meant: typo, accents, order, year, provider prefix', async ({ page, app }) => {
  await answer(page, 'get_vod_streams', [
    film(1, 'Matrix Resurrections (2021)'), film(2, 'FR | The Matrix (1999)'), film(3, 'Le Fabuleux Destin d\'Amélie Poulain (2001)'),
    film(4, '4K-FR - Dune : Deuxième partie (2024)'), film(5, 'FR | Dune (2021)'), film(6, 'FR | Dune (1984)'),
    film(7, 'VOSTFR | Le Roi Lion [HD]'), film(8, 'Le Roi Lion 2'), film(9, 'Les Lions du Kalahari'),
  ])
  await signIn(page, app.provider.url, 'demo-meant', '/#/recherche')
  for (const [query, title] of [
    ['matrix', 'The Matrix (1999)'], ['matrxi 1999', 'The Matrix (1999)'], ['amelie poulain', 'Amélie'], ['poulain amelie', 'Amélie'],
    ['dune 1984', 'Dune (1984)'], ['fr | dune 2021', 'Dune (2021)'], ['lion roi', 'Le Roi Lion [HD]'], ['canal horizon 12', 'Canal Horizon 12'],
  ]) {
    await searchField(page).fill(query)
    await expect(first(page), query).toContainText(title)
  }
})

test('opening a series then coming back keeps the search and the place', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-return', '/#/series?dossier=2')
  await navigation(page).getByRole('link', { name: 'Accueil' }).click()
  await search(page, 'chroniques')
  await tab(page, /^Séries/).click()
  await expect(page).toHaveURL(/type=series/)
  await expect(first(page)).toBeVisible()
  await results(page).hover()
  await page.mouse.wheel(0, 4_000)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(3_000)
  const place = await scrollTop(page)
  const address = page.url()
  // A click that scrolls nothing: on the card in the middle of the window.
  const seen = await page.evaluate(() => [...document.querySelectorAll('[data-search-results] [data-index]')].find((card) => {
    const { top, bottom } = card.getBoundingClientRect()
    return top > 150 && bottom < window.innerHeight
  })?.getAttribute('data-index'))
  await results(page).locator(`[data-index="${seen}"]`).getByRole('link').click()
  await expect(page).toHaveURL(/#\/series\/\d+/)
  await page.getByRole('button', { name: 'Retour', exact: true }).click()
  await expect(page).toHaveURL(address)
  await expect(searchField(page)).toHaveValue('chroniques')
  await expect.poll(() => scrollTop(page)).toBe(place)

  // The rows of "Tout" keep their place too.
  await tab(page, /^Tout/).click()
  await search(page, 'phare')
  const row = page.getByRole('list', { name: 'Films' })
  await row.evaluate((element) => { element.scrollLeft = 900 })
  await row.locator('[data-index="8"]').getByRole('link').click()
  await expect(page).toHaveURL(/#\/films\/\d+/)
  await page.goBack()
  await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBeGreaterThan(800)
})

test('a search changes nothing on the other screens', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-apart', '/#/films?dossier=2&tri=name_desc')
  const bar = page.locator('.catalog-bar')
  const card = page.locator('.catalog-list [data-index="0"]')
  await expect(bar).toContainText(/Action\s*650/)
  const before = await card.textContent()
  const store = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([key]) => /preferences|settings/i.test(key)).sort()))
  const kept = await store()

  await search(page, 'phare')
  await tab(page, /^Séries/).or(page.getByRole('button', { name: /^Dans Action/ })).first().click()
  await expect(tab(page, /^Tout/)).toBeVisible()
  await search(page, 'canal horizon')
  await expect(first(page)).toContainText('Canal Horizon')
  await searchField(page).press('Escape')

  await expect(page).toHaveURL(/#\/films\?dossier=2&tri=name_desc$/)
  await expect(bar).toContainText(/Action\s*650/)
  expect(await card.textContent()).toBe(before)
  await expect(searchField(page)).toHaveValue('')
  for (const [name, count] of [['TV en direct', /3\s200/], ['Séries', /1\s800/]] as const) {
    await navigation(page).getByRole('link', { name }).click()
    await expect(bar).toContainText(count)
  }
  expect(await store()).toBe(kept)
})

test('from a folder: the search stays in it until asked otherwise', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-scope', '/#/tv?dossier=2')
  await expect(page.locator('.catalog-bar')).toContainText('FR| Sport')
  await search(page, 'rivage 12')
  const chip = page.getByRole('button', { name: /^Dans FR\| Sport/ })
  await expect(chip).toBeVisible()
  await expect(first(page)).toContainText('Télé Rivage 12')
  await expectAccessible(page)

  await search(page, 'phare')
  await expect(page.getByText('Aucun résultat pour « phare » dans FR| Sport').last()).toBeVisible()
  await page.getByRole('button', { name: /^Voir 520 résultats ailleurs/ }).click()
  await expect(chip).toBeHidden()
  await expect(tab(page, /^Films/)).toContainText('407')
  await expect(page).toHaveURL(/#\/recherche\?q=phare$/)
})

test('tabs count each kind, and one without results leads to the others', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-tabs', '/#/recherche?q=sport')
  await expect(tab(page, /^Chaînes/)).toContainText('320')
  await expect(tab(page, /^Dossiers/)).toContainText('2')
  await expect(page.getByRole('status').filter({ hasText: '322 résultats pour « sport »' })).toBeVisible()
  await tab(page, /^Dossiers/).click()
  await results(page).getByRole('link', { name: /DE\| Sport/ }).click()
  await expect(page).toHaveURL(/#\/tv\?dossier=6$/)
  await page.goBack()

  await tab(page, /^Films/).click()
  await expect(page.getByText('Aucun film pour « sport »').last()).toBeVisible()
  await page.getByRole('button', { name: /^Voir 322 résultats ailleurs/ }).click()
  await expect(tab(page, /^Tout/)).toHaveAttribute('aria-selected', 'true')

  await search(page, 'xyzzy')
  await expect(page.getByText("Vérifiez l'orthographe", { exact: false })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('link', { name: 'Voir les films' }).click()
  await expect(page).toHaveURL(/#\/films$/)
})

test('nothing is said before an answer, and clearing the text stays here', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-clear')
  await searchField(page).focus()
  await search(page, 'phare')
  await expect(first(page)).toBeVisible()
  // Every text shown between two answers.
  await page.evaluate(() => {
    const seen: string[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => seen.push(document.querySelector('[data-search-results]')?.textContent ?? '')).observe(document.querySelector('main')!, { subtree: true, childList: true, characterData: true })
  })
  await searchField(page).pressSequentially(' oublié', { delay: 30 })
  await expect(page.getByText(/pour «\sphare oublié\s»/).first()).toBeAttached()
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen.filter((text) => text.includes('Aucun')))).toEqual([])

  await page.getByRole('search').getByRole('button', { name: /Effacer/ }).click()
  await expect(page).toHaveURL(/#\/recherche$/)
  await expect(page.getByText('Tapez un titre, une chaîne ou un dossier.', { exact: false })).toBeVisible()
  await expect(searchField(page)).toBeFocused()
  await expectAccessible(page)
})

test('search, choose and come back with the keyboard only', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-keyboard', '/#/series')
  await expect(page.locator('.catalog-bar')).toContainText(/1\s800/)
  await page.keyboard.press('Control+k')
  await expect(searchField(page)).toBeFocused()
  await page.keyboard.type('phare')
  await expect(first(page)).toBeVisible()
  await page.keyboard.press('ArrowDown')
  // The first card, not the "Tout voir" link above it.
  await expect(first(page).getByRole('link')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('list', { name: 'Séries' }).locator('[data-index="0"]').getByRole('link')).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(searchField(page)).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/films\/\d+/)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#\/recherche\?q=phare/)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#\/series$/)
})

test('results are complete as soon as every section has arrived', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'slow.get_vod_streams-search', '/#/recherche?q=phare')
  await expect(tab(page, /^Séries/)).toContainText('113')
  await expect(tab(page, /^Films/)).toContainText('407', { timeout: 15_000 })
})

test('a section that failed is said, the rest is searched', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'error500.get_vod_streams-search', '/#/recherche?q=phare')
  await expect(page.getByText('Le chargement des films a échoué. Ces résultats sont incomplets.')).toBeVisible()
  await expect(first(page)).toContainText('Phare')
  await expect(tab(page, /^Films/)).toHaveText('Films')
  await expectAccessible(page)
})

test('200,000 titles: the right one first, and the rest while scrolling', async ({ page, app }) => {
  test.setTimeout(120_000)
  await signIn(page, app.provider.url, 'huge-search', '/#/recherche')
  await expect(navigation(page).getByRole('link', { name: 'Films' })).toContainText(/150\s000/, { timeout: 60_000 })
  for (const [query, title] of [['canal horizon 12', 'Canal Horizon 12'], ['la serie sans fin', 'La Série sans fin'], ['serie sans fn', 'La Série sans fin'], ['phare oublie', 'Phare oublié']]) {
    await searchField(page).fill(query)
    await expect(first(page), query).toContainText(title, { timeout: 10_000 })
  }
  await search(page, 'phare')
  await tab(page, /^Films/).click()
  await expect(first(page)).toContainText('Phare')
  const list = page.getByRole('main').getByRole('list', { name: 'Films' })
  await results(page).hover()
  await expect(async () => {
    await page.mouse.wheel(0, 8_000)
    expect(Number(await list.getByRole('listitem').last().getAttribute('data-index'))).toBeGreaterThan(400)
  }).toPass({ timeout: 20_000 })
  await expectNoOverflow(page)
})

for (const viewport of SIZES) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    test('fits the window and is accessible', async ({ page, app }) => {
      await signIn(page, app.provider.url, `demo-search-${viewport.width}`)
      for (const address of ['recherche', 'recherche?q=phare', 'recherche?q=sport', 'recherche?q=phare&type=films', 'recherche?q=sport&type=dossiers', 'recherche?q=phare&type=films&dans=1']) {
        await page.goto(`/#/${address}`)
        if (address.includes('q=')) await expect(page.getByRole('status').filter({ hasText: /pour «\s/ })).toBeAttached()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await page.evaluate(() => { document.documentElement.dataset.scale = 'large' })
        await expectNoOverflow(page)
        await page.evaluate(() => { delete document.documentElement.dataset.scale })
      }
    })
  })
}
