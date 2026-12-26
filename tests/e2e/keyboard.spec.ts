import type { Locator, Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'
import { LONG_SERIES, callStore, episode, follow, heading, media, navigation, signIn, watchConsole } from './watch-steps'

const main = (page: Page) => page.getByRole('main')
const bar = (page: Page) => page.getByRole('region', { name: 'Lecture en cours' })
const searchField = (page: Page) => page.getByRole('searchbox', { name: 'Rechercher' })
const film = media('movie', '100001', 'Phare oublié (1980)')

watchConsole()

/** "seen", or what is wrong with the place of the focus. */
function focusState(page: Page): Promise<string> {
  return page.evaluate(() => {
    const focused = document.activeElement
    if (!focused || focused === document.body || focused === document.documentElement) return 'lost'
    // Focused by the application, to read a screen from its start: there is nothing to press there, hence no ring.
    if (focused.matches('main, [role="dialog"], [role="alertdialog"]')) return 'seen'
    const name = `<${focused.tagName.toLowerCase()}> ${focused.getAttribute('aria-label') ?? focused.textContent?.trim().slice(0, 40)}`

    const { left, top, width, height } = focused.getBoundingClientRect()
    const isOnTop = [0.5, 0.1, 0.9].some((part) => {
      const above = document.elementFromPoint(left + width * part, top + height / 2)
      return above !== null && (focused.contains(above) || above.contains(focused))
    })
    if (!isOnTop) return `hidden: ${name}`

    const hasRing = (element: Element, pseudo?: string) => {
      const { outlineStyle, outlineWidth } = getComputedStyle(element, pseudo)
      return outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2
    }
    // A text field shows it on the box drawn around it.
    return hasRing(focused) || hasRing(focused, '::after') || (focused.parentElement !== null && hasRing(focused.parentElement))
      ? 'seen' : `without a ring: ${name}`
  })
}
const expectFocusSeen = (page: Page, after: string) => expect.poll(() => focusState(page), `focus after ${after}`).toBe('seen')

async function press(page: Page, key: string) {
  await page.keyboard.press(key)
  await expectFocusSeen(page, key)
}
/** Tab until the target has the focus, checking every stop on the way. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  for (let stops = 0; stops < 40; stops++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await press(page, 'Tab')
  }
  await expect(target).toBeFocused()
}

test('connection, search, series, episode and playback without a mouse, the focus always in sight', async ({ page, app }) => {
  await page.goto('/')
  await expect(page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')).toBeFocused()
  await expectFocusSeen(page, 'opening')
  await page.keyboard.insertText(`Serveur : ${app.provider.url}\nIdentifiant : demo-tabs\nMot de passe : ${PASSWORD}`)
  await tabTo(page, page.getByRole('button', { name: 'Se connecter' }))
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Accueil')

  await press(page, '/')
  await expect(searchField(page)).toBeFocused()
  await page.keyboard.type('serie sans fin')
  const result = main(page).getByRole('link', { name: LONG_SERIES.title })
  // The results of the whole text, not those of its first letters.
  await expect(main(page).getByText('1 résultat pour « serie sans fin »')).toBeVisible()
  await press(page, 'ArrowDown')
  await expect(result).toBeFocused()
  await press(page, 'Enter')
  await expect(heading(page)).toHaveText(LONG_SERIES.title)
  await expectFocusSeen(page, 'opening the series')

  const before = app.vlc.requests.length
  await tabTo(page, main(page).getByRole('button', { name: 'Lire S1 É1' }))
  await press(page, 'Enter')
  await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
  await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
  await expectFocusSeen(page, 'starting the playback')

  await tabTo(page, bar(page).getByRole('button', { name: 'Mettre en pause' }))
  await press(page, 'Space')
  await expect(bar(page).getByText('En pause dans VLC')).toBeVisible()
  await expectFocusSeen(page, 'the pause')
  await tabTo(page, bar(page).getByRole('button', { name: 'Arrêter la lecture' }))
  await page.keyboard.press('Enter')
  await expect(bar(page)).toBeHidden()
  await press(page, 'Escape')
  await expect(page).toHaveURL(/#\/recherche\?q=serie/)
  await press(page, 'Escape')
  await expect(heading(page)).toHaveText('Accueil')
})

// Defect: whenever the element that has the focus disappears or becomes disabled, `document.activeElement` falls
// back to <body>. The keyboard still works from about the same place, but a screen reader starts again from the
// top of the page, and nothing shows where the focus is. Each test names the button and what happens to it.
test.describe('the focus is kept when the button that was pressed', () => {
  /** Presses it as a keyboard user would, then waits for what follows. */
  async function pressButton(page: Page, button: Locator, follows: () => Promise<void>) {
    await button.focus()
    await page.keyboard.press('Enter')
    await follows()
    await expectFocusSeen(page, 'the button is gone')
  }

  // ConnectView.vue: the page is replaced by the home page, which does not take the focus.
  test.fixme('signs in', async ({ page, app }) => {
    await page.goto('/')
    await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
      .fill(`${app.provider.url}/get.php?username=demo-focus-in&password=${PASSWORD}&type=m3u_plus`)
    await pressButton(page, page.getByRole('button', { name: 'Se connecter' }), () => expect(heading(page)).toHaveText('Accueil'))
  })

  // PlaybackBar.vue: the whole bar is removed with its button. As it ends the page, the next Tab even leaves the page.
  test.fixme('stops the playback', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-stop')
    await callStore(page, 'playback', 'play', film, {})
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    await pressButton(page, bar(page).getByRole('button', { name: 'Arrêter la lecture' }), () => expect(bar(page)).toBeHidden())
  })

  // PlaybackBar.vue: the button is `disabled` while the episode opens.
  test.fixme('goes to the next episode', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-next')
    await callStore(page, 'playback', 'play', episode(1, 1), {})
    await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    await pressButton(page, bar(page).getByRole('button', { name: /^Épisode suivant/ }), async () => {
      await expect(bar(page)).toContainText('S1 É2')
      await expect(bar(page).getByText('Lecture dans VLC')).toBeVisible()
    })
  })

  // MovieView.vue: the button is `disabled` while the film opens.
  test.fixme('starts a film again', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-again')
    await follow(page, '/films/100001')
    await main(page).getByRole('button', { name: 'Lire', exact: true }).click()
    app.vlc.advance(760)
    await expect(main(page).getByRole('button', { name: 'Reprendre à 12 min' })).toBeVisible()
    app.vlc.closeWindow()
    await expect(bar(page)).toBeHidden()
    await pressButton(page, main(page).getByRole('button', { name: 'Depuis le début' }), () => expect(bar(page).getByText('Lecture dans VLC')).toBeVisible())
  })

  // GlobalBanner.vue: the banner is removed with its button.
  test.fixme('puts a message aside', async ({ page, app }) => {
    await page.route('**/api/info', (route) => route.fulfill({ json: { version: '2.0.0', latestVersion: '2.1.0', releaseUrl: 'https://example.com/' } }))
    await signIn(page, app.provider.url, 'demo-focus-banner')
    await pressButton(page, page.getByRole('button', { name: 'Masquer ce message' }), () => expect(page.getByText('ZkPlayer 2.1.0 est disponible.')).toBeHidden())
  })

  // DataSection.vue: the button becomes `disabled`, since the history is empty.
  test.fixme('clears the history', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-clear')
    await callStore(page, 'history', 'recordStart', film)
    await follow(page, '/reglages')
    await pressButton(page, page.getByRole('button', { name: "Effacer l'historique" }), () => expect(page.getByText('Votre historique est vide.')).toBeVisible())
  })

  // TopBar.vue: the button becomes `disabled`. AppShell.vue looks for a lost focus one tick later, before the browser has moved it.
  test.fixme('goes back to the first screen', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-back')
    await navigation(page).getByRole('link', { name: 'Films' }).click()
    await expect(heading(page)).toHaveText('Films')
    await pressButton(page, page.getByRole('button', { name: 'Retour', exact: true }), () => expect(heading(page)).toHaveText('Accueil'))
  })

  // SeriesDetailView.vue: the message is replaced by the episodes.
  test.fixme('tries again a section that failed', async ({ page, app }) => {
    await signIn(page, app.provider.url, 'demo-focus-retry')
    app.provider.setFailure('demo-focus-retry', 'error500')
    await follow(page, `/series/${LONG_SERIES.id}`)
    const retry = main(page).getByRole('button', { name: 'Réessayer' })
    await expect(retry).toBeVisible()
    app.provider.setFailure('demo-focus-retry', null)
    await pressButton(page, retry, () => expect(main(page).getByRole('button', { name: 'Lire S1 É1' })).toBeVisible())
  })
})

// Defect: SearchBox.vue waits 150 ms after the last letter before it searches. Enter takes it into account, the down
// arrow does not: it goes to a result of the previous letters, which disappears with the focus.
test.fixme('the down arrow pressed right after the last letter leads to a result of the whole text', async ({ page, app }) => {
  await signIn(page, app.provider.url, 'demo-fast-typing')
  await searchField(page).focus()
  await page.keyboard.type('serie')
  await expect(main(page).getByText('4 résultats pour « serie »')).toBeVisible()
  await page.keyboard.type(' sans fin')
  await page.keyboard.press('ArrowDown')
  await expect(main(page).getByText('1 résultat pour « serie sans fin »')).toBeVisible()
  await expect(main(page).getByRole('link', { name: LONG_SERIES.title })).toBeFocused()
})
