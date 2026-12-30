// Small things that were wrong once, on screens that have their own tests elsewhere.
import type { Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'
import {
  LONG_SERIES, callStore, episode, expectAccessible, expectNoOverflow, expectOnScreen, follow, heading, media, navigation, signIn, toast, undo, watchConsole,
} from './watch-steps'

const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('region', { name: 'Lecture en cours' })
const section = (page: Page, name: string) => navigation(page).getByRole('link', { name })
const accountMenu = (page: Page) => page.locator('.account-trigger')
const folderColumn = (page: Page) => page.getByRole('navigation', { name: 'Dossiers' })
const sortButton = (page: Page) => page.getByRole('button', { name: /^Trier/ })
const scrollTop = (page: Page) => page.evaluate(() => document.querySelector('main')!.scrollTop)
const film = media('movie', '100001', 'Phare oublié (1980)')
const firstEpisode = episode(1, 1)

watchConsole()

test.describe('with a finger', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })

  test('the buttons of a channel are in sight, and its logo starts it', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-finger')
    await follow(page, '/tv')
    const card = page.locator('.channel-card').first()
    const favorite = card.getByRole('button', { name: 'Ajouter aux favoris' })
    await expect(card.locator('.channel-card-actions')).toHaveCSS('opacity', '1')
    const size = (await favorite.boundingBox())!
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(24)
    await expectAccessible(page)

    await favorite.tap()
    await expect(favorite).toHaveAttribute('aria-pressed', 'true')
    await expect(favorite).toHaveAttribute('title', 'Retirer des favoris')
    const logo = (await card.locator('.channel-card-logo').boundingBox())!
    await page.touchscreen.tap(logo.x + logo.width / 2, logo.y + logo.height / 2)
    await expect(bar(page)).toBeVisible()
  })
})

test('with a mouse, the buttons of a channel only take the clicks once they show', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-mouse')
  await follow(page, '/tv')
  const actions = page.locator('.channel-card-actions').first()
  await expect(actions).toHaveCSS('pointer-events', 'none')
  await page.locator('.channel-card').first().hover()
  await expect(actions).toHaveCSS('pointer-events', 'auto')
})

test('a partial update says so, once', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-partial')
  await page.route('**/api/fetch', (route) => (route.request().postData()!.includes('action=get_vod_streams')
    ? route.fulfill({ status: 502, json: { error: { code: 'http', status: 500, message: 'Le fournisseur a refusé la demande.' } } })
    : route.fallback()))
  const update = async () => {
    await accountMenu(page).click()
    await page.getByRole('menuitem', { name: 'Actualiser le catalogue' }).click()
  }
  await update()
  const partial = page.getByText("Une partie du catalogue n'a pas pu être actualisée.")
  await expect(partial).toBeVisible()
  await expect(page.getByText('Catalogue actualisé')).toBeHidden()
  await page.getByRole('button', { name: 'Fermer' }).click()

  await section(page, 'Films').click()
  await update()
  await expect(accountMenu(page)).not.toContainText('Actualisation…')
  await expect(main(page).getByText(/L'actualisation des films a échoué/)).toBeVisible()
  await expect(partial).toBeHidden()
})

test('"Annuler" acts on the account where the change was made', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-undo-first')
  await callStore(page, 'library', 'createFolder', 'Soirées')
  await follow(page, '/films/100001')
  await main(page).getByRole('button', { name: 'Ajouter à un dossier' }).click()
  await page.getByRole('dialog').getByRole('checkbox', { name: /Soirées/ }).check()
  await page.getByRole('button', { name: 'Terminé' }).click()

  await follow(page, '/connexion')
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
    .fill(`${app.provider.url}/get.php?username=demo-undo-second&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(accountMenu(page)).toContainText('demo-undo-second')
  await undo(page).click()
  const folders = await page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.includes('data')).map(([, value]) => value).join())
  expect(folders).toContain('Soirées')
  expect(folders).not.toContain('Phare oublié')
})

test('a section opens again on its last folder, and its link goes back to the top', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-last-folder')
  await section(page, 'Films').click()
  await folderColumn(page).getByRole('button', { name: /^Comédie/ }).click()
  await section(page, 'Accueil').click()
  await section(page, 'Films').click()
  await expect(page).toHaveURL(/#\/films\?dossier=3$/)

  await main(page).hover()
  await page.mouse.wheel(0, 2_000)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(1_000)
  await section(page, 'Films').click()
  await expect.poll(() => scrollTop(page)).toBe(0)
  await expect(page).toHaveURL(/#\/films\?dossier=3$/)

  await folderColumn(page).getByRole('button', { name: /^Tous/ }).click()
  await section(page, 'Accueil').click()
  await section(page, 'Films').click()
  await expect(page).toHaveURL(/#\/films$/)
})

test.describe('search', () => {
  test('sorts its results, in the whole catalog and in a folder', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-search-sort')
    await follow(page, '/recherche?q=phare&type=films')
    await expect(sortButton(page)).toContainText('Pertinence')
    await sortButton(page).click()
    await expect(page.getByRole('menuitemradio')).toHaveText(['Pertinence', 'Nom A-Z', 'Nom Z-A', 'Ajouts récents', 'Note'])
    await page.getByRole('menuitemradio', { name: 'Note' }).click()
    await expect(page).toHaveURL(/tri=rating/)
    const notes = async () => (await page.locator('.poster-card').allTextContents()).map((card) => Number(/Note (\d+(?:,\d)?)/.exec(card)?.[1].replace(',', '.') ?? 0))
    await expect.poll(async () => {
      const found = await notes()
      return found.length > 5 && found[0] > 8 && found.every((note, i) => i === 0 || note <= found[i - 1])
    }).toBe(true)
    await expectAccessible(page)

    // Kept with the search, on another tab and with other words, but not for the next search.
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('jardin')
    await expect(page).toHaveURL(/q=jardin&type=films&tri=rating/)
    await page.getByRole('tab', { name: /^Tout/ }).click()
    await expect(sortButton(page)).toContainText('Note')
    await follow(page, '/films?dossier=3')
    await page.getByRole('searchbox', { name: 'Rechercher' }).fill('phare')
    await expect(sortButton(page)).toContainText('Pertinence')
    await sortButton(page).click()
    await page.getByRole('menuitemradio', { name: 'Nom Z-A' }).click()
    await expect(page).toHaveURL(/dans=3&tri=name_desc/)
    const titles = await page.locator('.poster-card .media-title').allTextContents()
    expect(titles).toEqual([...titles].sort((a, b) => b.localeCompare(a, 'fr', { numeric: true, sensitivity: 'base' })))
  })

  test("finds the user's own folders, before those of the provider", async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-own-folder')
    await callStore(page, 'library', 'createFolder', 'Comédies du dimanche')
    await follow(page, '/recherche?q=comedie&type=dossiers')
    const results = main(page).getByRole('list', { name: 'Dossiers' }).getByRole('link')
    await expect(results.first()).toHaveText(/Comédies du dimanche\s*Ma liste/)
    await expect(results.nth(1)).toHaveText(/Comédie\s*650/)
    await results.first().click()
    await expect(heading(page)).toHaveText('Comédies du dimanche')
    await follow(page, '/recherche?q=dimanche')
    await expect(main(page).getByRole('link', { name: 'Comédies du dimanche' })).toBeVisible()
  })
})

test('a playlist without ratings does not offer to sort by them', async ({ page, app }) => {
  await page.goto('/')
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur').fill(`${app.provider.url}/playlist/demo-unrated.m3u?token=t1`)
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()
  await follow(page, '/films')
  await sortButton(page).click()
  await expect(page.getByRole('menuitemradio')).toHaveText(['Nom A-Z', 'Nom Z-A', 'Ajouts récents'])
})

test('a card of "Reprendre" puts its series in the favourites and in a folder, and the history tells what is left', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-resume-menu')
  await callStore(page, 'history', 'recordStart', firstEpisode)
  await callStore(page, 'history', 'recordProgress', firstEpisode, 600, 2_700)
  const card = page.locator('.resume-card')
  await expect(card).toContainText('Reste 35 min')
  await card.getByRole('button', { name: 'Autres actions' }).click()
  await expectAccessible(page)
  await page.getByRole('menuitem', { name: 'Ajouter aux favoris' }).click()
  await expect(toast(page, `Ajouté aux favoris : ${LONG_SERIES.title}`)).toBeVisible()
  await card.getByRole('button', { name: 'Autres actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Retirer des favoris' })).toBeVisible()
  await page.getByRole('menuitem', { name: 'Ajouter à un dossier' }).click()
  await expect(page.getByRole('dialog')).toContainText(LONG_SERIES.title)
  await page.keyboard.press('Escape')

  await follow(page, '/ma-liste/historique')
  await expect(main(page).getByRole('listitem').first()).toContainText('Reste 35 min')
  await follow(page, '/ma-liste/favoris')
  await expect(main(page).getByRole('link', { name: LONG_SERIES.title })).toBeVisible()
})

test('on a card of "Reprendre", the whole picture resumes and everything else opens the page', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-resume-zones')
  await callStore(page, 'history', 'recordStart', firstEpisode)
  await callStore(page, 'history', 'recordProgress', firstEpisode, 600, 2_700)
  const card = page.locator('.resume-card')
  const { width, height } = (await card.boundingBox())!
  const picture = (await card.locator('.resume-card-art').boundingBox())!
  const before = app.vlc.requests.length

  // Under the menu button, and right next to the picture.
  for (const position of [{ x: width - 6, y: height - 12 }, { x: picture.width + 4, y: height / 2 }]) {
    await card.click({ position })
    await expect(heading(page)).toHaveText(LONG_SERIES.title)
    await page.goBack()
    await expect(heading(page)).toHaveText('Accueil')
  }
  expect(app.vlc.requests).toHaveLength(before)

  // In a corner, away from the icon.
  await card.click({ position: { x: 5, y: 5 } })
  await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
  const { queue, startAt } = app.vlc.requests[before]
  expect([queue[0].key, startAt]).toEqual([firstEpisode.key, 600])
  await expect(heading(page)).toHaveText('Accueil')
})

test('"Précédent" closes the menu and the dialogs of the screen it leaves', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-behind')
  await follow(page, '/films/100001')
  await main(page).getByRole('button', { name: 'Ajouter à un dossier' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toBeHidden()

  await section(page, 'Films').click()
  await accountMenu(page).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('menu')).toBeHidden()
})

test('the seek bar moves on after its handle was brought back to where it was', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-handle')
  await callStore(page, 'playback', 'play', film, {})
  await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  app.vlc.advance(600)
  const seek = bar(page).getByRole('slider')
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(590)
  await page.evaluate(() => document.querySelector<HTMLInputElement>('.seekbar')!.addEventListener('change', () => { document.title = 'changed' }))
  const { x, y, width, height } = (await seek.boundingBox())!
  const at = x + width * (Number(await seek.inputValue()) / Number(await seek.getAttribute('max')))
  await page.mouse.move(at, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(at + 200, y + height / 2, { steps: 4 })
  await page.mouse.move(at, y + height / 2, { steps: 4 })
  await page.mouse.up()
  const held = Number(await seek.inputValue())
  app.vlc.advance(300)
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(held + 200)

  await page.mouse.click(x + width * 0.8, y + height / 2)
  await expect(page).toHaveTitle('changed')
  const wanted = Number(await seek.getAttribute('max')) * 0.8
  await expect.poll(async () => Math.abs(Number(await seek.inputValue()) - wanted)).toBeLessThan(120)
})

test('a reload keeps the place in the list and the tab of the favourites', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-reload')
  await callStore(page, 'library', 'toggleFavorite', film)
  await callStore(page, 'library', 'toggleFavorite', media('live', '1', 'TF1'))
  await follow(page, '/ma-liste/favoris')
  await page.getByRole('tab', { name: /^Films/ }).click()
  await expect(page).toHaveURL(/favoris\?type=films$/)
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Films/ })).toHaveAttribute('aria-selected', 'true')

  await follow(page, '/films')
  await main(page).hover()
  await page.mouse.wheel(0, 9_000)
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(8_000)
  const place = await scrollTop(page)
  await page.reload()
  await expect.poll(() => scrollTop(page)).toBe(place)
})

test('a deleted folder leaves a single "Dossiers" behind', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-deleted')
  await callStore(page, 'library', 'createFolder', 'Soirées')
  await follow(page, '/ma-liste/dossiers')
  await main(page).getByRole('link', { name: /Soirées/ }).click()
  await main(page).getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click()
  await expect(page).toHaveURL(/#\/ma-liste\/dossiers$/)
  await page.getByRole('button', { name: 'Retour', exact: true }).click()
  await expect(heading(page)).toHaveText('Accueil')
})

test('after a sign-out, the next account starts from the home page', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-leaves')
  await follow(page, '/films/100001')
  await expect(heading(page)).toHaveText(/Phare oublié/)
  await accountMenu(page).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page).toHaveURL(/#\/connexion$/)
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('zkplayer:tab:')))).toEqual([])
  await page.goBack()
  await expect(page).toHaveURL(/#\/connexion$/)
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
    .fill(`${app.provider.url}/get.php?username=demo-arrives&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Accueil')
})

test('the same when the account in use is forgotten from the connection page', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-forgotten')
  await follow(page, '/films/100001')
  await follow(page, '/connexion')
  await page.getByRole('button', { name: 'Oublier le compte demo-forgotten' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: /Oublier/ }).click()
  await expect(page.getByRole('region', { name: 'Votre compte' })).toBeHidden()
  await page.goBack()
  await expect(page).toHaveURL(/#\/connexion$/)
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
    .fill(`${app.provider.url}/get.php?username=demo-after&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Accueil')
})

test('Escape leaves the connection page, unless something was typed', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-escape')
  await follow(page, '/connexion')
  const field = page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
  await expect(field).toBeFocused()
  await field.fill('http')
  await page.keyboard.press('Escape')
  await expect(field).toHaveValue('http')
  await field.fill('')
  await page.keyboard.press('Escape')
  await expect(heading(page)).toHaveText('Accueil')
})

test('Escape from a page opened with the keyboard gives the focus back to its card', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-card')
  await follow(page, '/films')
  const card = page.locator('.poster-card-link').nth(8)
  await card.focus()
  await page.keyboard.press('ArrowRight')
  const next = page.locator('.poster-card-link').nth(9)
  await expect(next).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#\/films\/\d+$/)
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#\/films$/)
  await expect(next).toBeFocused()
})

test.describe('narrow windows', () => {
  test.use({ viewport: { width: 700, height: 600 } })

  test('with everything enlarged, the playback bar keeps one line and the count is whole', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-large')
    await callStore(page, 'preferences', 'update', { uiScale: 'large' })
    await callStore(page, 'playback', 'play', firstEpisode, {})
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    await follow(page, '/films?dossier=3')
    for (const width of [640, 700, 790]) {
      await page.setViewportSize({ width, height: 600 })
      await expectNoOverflow(page)
      const middle = (box: { y: number; height: number } | null) => box!.y + box!.height / 2
      const stop = middle(await bar(page).getByRole('button', { name: 'Arrêter la lecture' }).boundingBox())
      const pause = middle(await bar(page).getByRole('button', { name: 'Mettre en pause' }).boundingBox())
      expect(Math.abs(stop - pause)).toBeLessThan(4)
      const count = (await page.locator('.catalog-count').boundingBox())!
      const menu = (await page.locator('.category-menu-button').boundingBox())!
      expect(count.x + count.width).toBeLessThanOrEqual(menu.x)
    }
  })

  test('at 200 % zoom during the playback, the five sections are whole', async ({ page, app }) => {
    await page.setViewportSize({ width: 683, height: 330 })
    await signIn(page, app.provider.url, 'demo-zoom')
    await callStore(page, 'playback', 'play', film, {})
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    for (const link of await navigation(page).getByRole('link').all()) await expectOnScreen(link)
  })

  test('in the settings, the Tab key never leads under the bar of the sections', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-settings-tab')
    await follow(page, '/reglages')
    await page.locator('.settings-section').first().getByRole('button').first().focus()
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => {
        const focused = document.activeElement
        if (!focused?.closest('.settings-section')) return true
        return focused.getBoundingClientRect().top >= document.querySelector('.settings-nav')!.getBoundingClientRect().bottom
      })).toBe(true)
    }
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Shift+Tab')
      expect(await page.evaluate(() => {
        const focused = document.activeElement
        if (!focused?.closest('.settings-section')) return true
        return focused.getBoundingClientRect().top >= document.querySelector('.settings-nav')!.getBoundingClientRect().bottom
      })).toBe(true)
    }
  })
})

test('in high contrast, the section, the folder and the tab in use have a border', async ({ page, app }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await signIn(page, app.provider.url, 'demo-contrast')
  await follow(page, '/films?dossier=3')
  await expect(section(page, 'Films')).toHaveCSS('border-top-width', '2px')
  await expect(folderColumn(page).getByRole('button', { name: /^Comédie/ })).toHaveCSS('border-top-width', '2px')
  await follow(page, '/recherche?q=phare')
  await expect(page.getByRole('tab', { name: /^Tout/ })).toHaveCSS('border-top-width', '2px')
})
