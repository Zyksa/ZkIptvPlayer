import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import type { CatalogItem, SavedMedia } from '../../src/contracts'
import { CLIP_SECONDS, openFakeDesktop, type FakeDesktop } from '../fixtures/fake-tauri'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test as base } from './fixtures'

const SIZES = [{ width: 1366, height: 768 }, { width: 900, height: 600 }, { width: 360, height: 740 }]
const MB = 1024 * 1024

const test = base.extend<{ desktop: FakeDesktop }>({
  desktop: async ({ page }, use) => use(await openFakeDesktop(page)),
})

/** What the browser says by itself of a missing poster or of a cut stream, and the updater of a failure. */
const EXPECTED_ERROR = /^(Failed to load resource|\[update\])/

/** Nothing secret may reach the console, and nothing unexpected either. */
test.beforeEach(async ({ page }) => {
  const secret = new RegExp(PASSWORD)
  page.on('console', (message) => {
    expect.soft(message.text(), 'console').not.toMatch(secret)
    if (message.type() === 'error') expect.soft(message.text(), 'console error').toMatch(EXPECTED_ERROR)
  })
  page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
})

// ---------------------------------------------------------------- what every test does

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' })
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const title = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 })
const time = (page: Page) => page.locator('.player-time')
const bars = (page: Page) => page.getByRole('group', { name: 'Commandes de lecture' })

/** The three sections are there. */
async function catalogReady(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const stores = document.querySelector<VueContainer>('#app')?.__vue_app__?.config.globalProperties.$pinia._s
    return ['live', 'movie', 'series'].every((kind) => (stores?.get('catalog')?.list(kind, null, 'name_asc').length ?? 0) > 0)
  })).toBe(true)
}

async function signIn(page: Page, server: string, username: string) {
  await page.goto('/')
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
    .fill(`${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()
  await catalogReady(page)
}

interface VueContainer extends Element {
  __vue_app__: { config: { globalProperties: {
    $router: { push(address: string): Promise<unknown> }
    $pinia: { _s: Map<string, {
      play(media: unknown, options: unknown): Promise<void>
      itemById(kind: string, id: string): CatalogItem | undefined
      list(kind: string, category: string | null, sort: string): CatalogItem[]
    }> }
  } } }
}
/** As a screen would, whatever the screens look like. Channels come with their folder. */
async function play(page: Page, media: SavedMedia) {
  await page.evaluate((asked) => {
    const stores = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia._s
    const catalog = stores.get('catalog')!
    const folder = asked.kind === 'live' ? catalog.itemById('live', asked.id)?.categoryId : undefined
    void stores.get('playback')!.play(asked, folder ? { siblings: catalog.list('live', folder, 'name_asc') } : {})
  }, media)
}
async function follow(page: Page, address: string) {
  await page.evaluate(async (to) => {
    await document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$router.push(to)
  }, address)
}
/** The first channels of the folder of channel 1, in the order of the lists. */
function firstChannels(page: Page): Promise<{ id: string; title: string }[]> {
  return page.evaluate(() => {
    const catalog = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia._s.get('catalog')!
    return catalog.list('live', catalog.itemById('live', '1')!.categoryId, 'name_asc').slice(0, 5).map(({ id, title: name }) => ({ id, title: name }))
  })
}
const film = (id = '100001'): SavedMedia => ({ key: `movie:${id}`, kind: 'movie', id, title: `Film ${id}` })
const channel = ({ id, title: name }: { id: string; title: string }): SavedMedia => ({ key: `live:${id}`, kind: 'live', id, title: name })

async function playFilm(page: Page) {
  await play(page, film())
  await expect(button(page, 'Mettre en pause')).toBeVisible()
  await expect(time(page)).toBeVisible()
}
const stored = (page: Page, text: string) => page.evaluate((wanted) => JSON.stringify(localStorage).includes(wanted), text)
/** Position kept for a content, in seconds. */
function keptPosition(page: Page, key: string): Promise<number> {
  return page.evaluate((wanted) => {
    for (const name of Object.keys(localStorage).filter((name) => name.startsWith('zkplayer.data.'))) {
      const { history } = JSON.parse(localStorage.getItem(name)!) as { history: { key: string; position: number }[] }
      const entry = history.find((candidate) => candidate.key === wanted)
      if (entry) return entry.position
    }
    return -1
  }, key)
}
async function still(page: Page) {
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
  await page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)))
}
async function expectAccessible(page: Page) {
  await still(page)
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([])
}
async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  // Everything that can be pressed is inside the window.
  const outside = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.player button, .player input, .ui-dialog button')]
    .filter((element) => element.checkVisibility() && !element.closest('.player-channels-list'))
    .filter((element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return left < 0 || top < 0 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5
    }).map((element) => element.getAttribute('aria-label') ?? element.textContent))
  expect(outside).toEqual([])
}
/** Set ZKPLAYER_SHOTS to a folder to look at the screens. */
async function shoot(page: Page, name: string) {
  if (!process.env.ZKPLAYER_SHOTS) return
  await still(page)
  await page.screenshot({ path: `${process.env.ZKPLAYER_SHOTS}/${name}.png` })
}

// ---------------------------------------------------------------- playback

test.describe('playback', () => {
  test('says what is happening until the first image, then plays', async ({ page, app, desktop }) => {
    desktop.stream = { answer: 'plays', delayMs: 3_000 }
    await signIn(page, app.provider.url, 'demo-open')
    await play(page, film())
    await expect(title(page)).toHaveText('Film 100001')
    const step = page.getByRole('main').getByRole('status')
    await expect(step).toHaveText('Connexion au serveur…')
    await expect(step).toHaveText("Réception de l'image…")
    await expect(time(page)).toHaveText(/0:0\d \/ 45:00$/)
    await expect(step).toHaveCount(0)
    await expect(page).toHaveTitle('Film 100001 - ZkPlayer')
    expect(desktop.opened).toHaveLength(1)
    expect(desktop.opened[0]).toMatchObject({ kind: 'vod', mode: 'remux', startAt: 0 })
  })

  test('a channel that sends nothing is explained within 15 seconds', async ({ page, app, desktop }) => {
    test.slow()
    desktop.stream = { answer: 'silent' }
    await signIn(page, app.provider.url, 'demo-dead')
    const [first, second] = await firstChannels(page)
    const startedAt = Date.now()
    await play(page, channel(first))
    await expect(page.getByText('Le serveur met du temps à répondre…')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('alert').filter({ hasText: 'Cette chaîne ne répond pas' })).toBeVisible({ timeout: 16_000 })
    expect(Date.now() - startedAt).toBeLessThan(16_000)
    await expectAccessible(page)

    desktop.stream = { answer: 'plays' }
    await page.getByRole('alert').getByRole('button', { name: 'Chaîne suivante' }).click()
    await expect(title(page)).toHaveText(second.title)
    await expect(page.getByText('Cette chaîne ne répond pas')).toBeHidden()
    await expect(button(page, 'Mettre en pause')).toBeVisible()
  })

  test('a refusal can be tried again', async ({ page, app, desktop }) => {
    desktop.stream = { answer: 'refused' }
    await signIn(page, app.provider.url, 'demo-refused')
    await play(page, film())
    await expect(page.getByText('Votre fournisseur refuse la lecture')).toBeVisible()
    desktop.stream = { answer: 'plays' }
    await button(page, 'Réessayer').click()
    await expect(time(page)).toBeVisible()
    await page.keyboard.press('Space')
    await expect(button(page, 'Lire')).toBeVisible()
  })

  test('the bars leave the picture, and come back at the first gesture', async ({ page, app, desktop }) => {
    test.slow()
    await signIn(page, app.provider.url, 'demo-bars')
    expect(desktop.isFullscreen).toBe(false)
    await playFilm(page)
    await page.mouse.move(400, 300)
    await expect(bars(page)).toBeHidden({ timeout: 6_000 })

    // The first Tab already lands on a button, which then holds the bars.
    await page.keyboard.press('Tab')
    await expect(button(page, 'Retour (Échap)')).toBeFocused()
    await page.waitForTimeout(4_500)
    await expect(bars(page)).toBeVisible()

    // A click also gives the focus to a button, without holding anything.
    await button(page, 'Couper le son (M)').click()
    await expect(bars(page)).toBeHidden({ timeout: 6_000 })
    await page.mouse.move(410, 310)
    await expect(bars(page)).toBeVisible()

    await button(page, 'Options').click()
    await page.waitForTimeout(4_500)
    await expect(page.getByRole('menuitemradio', { name: 'Normale' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()

    await page.keyboard.press('Space')
    await expect(title(page)).toBeVisible()
  })

  test('the space bar belongs to the focused button, otherwise to the playback', async ({ page, app, desktop }) => {
    await signIn(page, app.provider.url, 'demo-space')
    await playFilm(page)
    const favorite = button(page, 'Ajouter aux favoris')
    await favorite.focus()
    await page.keyboard.press('Space')
    await expect(favorite).toHaveAttribute('aria-pressed', 'true')
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    await expect.poll(() => stored(page, 'movie:100001')).toBe(true)

    await page.getByRole('main').focus()
    await page.keyboard.press('Space')
    await expect(button(page, 'Lire')).toBeVisible()
    expect(desktop.opened).toHaveLength(1)
  })

  test('every shortcut works', async ({ page, app, desktop }) => {
    test.slow()
    desktop.stream = { answer: 'plays', durationSec: 600 }
    await signIn(page, app.provider.url, 'demo-keys')
    await playFilm(page)
    const seconds = async () => {
      const [, minutes, rest] = /(\d+):(\d\d) \//.exec(await time(page).innerText())!
      return Number(minutes) * 60 + Number(rest)
    }
    await page.keyboard.press('Space')
    await expect(button(page, 'Lire')).toBeVisible()
    const start = await seconds()
    await page.keyboard.press('ArrowRight')
    await expect.poll(seconds).toBe(start + 10)
    await page.keyboard.press('Shift+ArrowRight')
    await expect.poll(seconds).toBe(start + 70)
    await page.keyboard.press('ArrowLeft')
    await expect.poll(seconds).toBe(start + 60)

    const volume = page.getByRole('slider', { name: 'Volume' })
    await page.keyboard.press('ArrowDown')
    await expect(volume).toHaveAttribute('aria-valuetext', '90 %')
    await page.keyboard.press('ArrowUp')
    await expect(volume).toHaveAttribute('aria-valuetext', '100 %')
    await page.keyboard.press('m')
    await expect(button(page, 'Remettre le son (M)')).toBeVisible()

    await page.keyboard.press('f')
    await expect.poll(() => desktop.isFullscreen).toBe(true)
    await expect(button(page, 'Fermer ZkPlayer')).toBeHidden()
    await page.keyboard.press('Escape')
    await expect.poll(() => desktop.isFullscreen).toBe(false)
    await expect(button(page, 'Fermer ZkPlayer')).toBeVisible()
    await expect(title(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(navigation(page)).toBeVisible()
    await expect(page).toHaveURL(/#\/$/)
  })

  test('one click pauses, two change the fullscreen only', async ({ page, app, desktop }) => {
    await signIn(page, app.provider.url, 'demo-clicks')
    await playFilm(page)
    const picture = page.locator('.player-surface')
    await picture.dblclick({ position: { x: 300, y: 300 } })
    await expect.poll(() => desktop.isFullscreen).toBe(true)
    await page.waitForTimeout(400)
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    await picture.click({ position: { x: 300, y: 300 } })
    await expect(button(page, 'Lire')).toBeVisible()
  })

  test('PageDown and PageUp change the channel, and the folder opens beside the picture', async ({ page, app, desktop }) => {
    await signIn(page, app.provider.url, 'demo-zap')
    const channels = await firstChannels(page)
    await play(page, channel(channels[0]))
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    await page.keyboard.press('PageDown')
    await expect(title(page)).toHaveText(channels[1].title)
    await page.keyboard.press('PageUp')
    await expect(title(page)).toHaveText(channels[0].title)
    await expect(page.locator('.player-time')).toHaveCount(0)

    const opener = button(page, 'Chaînes du dossier')
    await opener.click()
    const panel = page.locator('.player-channels')
    const current = panel.locator('[aria-current="true"]')
    await expect(current).toContainText(channels[0].title)
    await expect(current.getByRole('button').first()).toBeFocused()
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await expect(opener).toBeFocused()

    await opener.click()
    await panel.getByRole('button', { name: channels[2].title, exact: true }).click()
    await expect(panel).toBeHidden()
    await expect(title(page)).toHaveText(channels[2].title)
    await button(page, 'Chaîne suivante').click()
    await expect(title(page)).toHaveText(channels[3].title)
    expect(desktop.opened.at(-1)).toMatchObject({ kind: 'live', startAt: 0 })
  })

  test('the options and the tracks change what is playing', async ({ page, app, desktop }) => {
    desktop.stream = {
      answer: 'plays',
      audioTracks: [{ index: 1, codec: 'aac', language: 'fre' }, { index: 2, codec: 'ac3', language: 'eng', title: 'Commentaire' }],
    }
    await signIn(page, app.provider.url, 'demo-options')
    await playFilm(page)
    await button(page, 'Langue audio').click()
    await expect(page.getByRole('menuitemradio', { name: 'Automatique' })).toHaveAttribute('aria-checked', 'true')
    await expectAccessible(page)
    await page.getByRole('menuitemradio', { name: 'Anglais Commentaire' }).click()
    await expect.poll(() => desktop.opened.at(-1)?.audioTrack).toBe(2)

    await button(page, 'Options').click()
    await page.getByRole('menuitemradio', { name: '1,5 fois' }).click()
    await expect.poll(() => page.locator('video').evaluate((video: HTMLVideoElement) => video.playbackRate)).toBe(1.5)
    await button(page, 'Options').click()
    await page.getByRole('menuitemcheckbox', { name: 'Amplifier le son' }).click()
    await expect.poll(() => stored(page, 'audioBoost\\":true')).toBe(true)

    desktop.vlc = 'missing'
    await button(page, 'Options').click()
    await page.getByRole('menuitem', { name: 'Ouvrir dans VLC' }).click()
    await expect(page.getByText("VLC n'est pas installé sur cet ordinateur.")).toBeVisible()
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    desktop.vlc = 'works'
    await button(page, 'Options').click()
    await page.getByRole('menuitem', { name: 'Ouvrir dans VLC' }).click()
    await expect(navigation(page)).toBeVisible()
  })

  test('sound without an image is said', async ({ page, app, desktop }) => {
    desktop.stream = { answer: 'sound' }
    await signIn(page, app.provider.url, 'demo-radio')
    await play(page, channel((await firstChannels(page))[0]))
    await expect(page.getByText('Son uniquement')).toBeVisible()
    await shoot(page, 'sound-only')
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    await expectAccessible(page)
  })
})

test.describe('the end', () => {
  async function jumpToEnd(page: Page) {
    await page.getByRole('slider', { name: 'Position dans la vidéo' }).focus()
    await page.keyboard.press('End')
  }

  test('of a film leads to its page', async ({ page, app, desktop }) => {
    desktop.stream = { answer: 'plays', durationSec: CLIP_SECONDS }
    await signIn(page, app.provider.url, 'demo-film-end')
    await playFilm(page)
    await jumpToEnd(page)
    await expect(page).toHaveURL(/#\/films\/100001$/)
    await expect(navigation(page)).toBeVisible()

    // Started from that page: the same one comes back, without piling up in the history.
    const entries = await page.evaluate(() => history.length)
    await playFilm(page)
    await jumpToEnd(page)
    await expect(navigation(page)).toBeVisible()
    await expect(page).toHaveURL(/#\/films\/100001$/)
    expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(entries + 1)
  })

  async function playEpisode(page: Page): Promise<string> {
    const series = await page.evaluate(async () => {
      const catalog = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia._s.get('catalog')!
      const store = catalog as unknown as { seriesDetail(id: string): Promise<{ seasons: { episodes: { id: string; season: number; number: number; title: string }[] }[] }> }
      for (const { id, title: name } of catalog.list('series', null, 'name_asc')) {
        const { seasons } = await store.seriesDetail(id)
        if ((seasons[0]?.episodes.length ?? 0) > 1) return { id, name, episode: seasons[0].episodes[0] }
      }
      throw new Error('No series')
    })
    await play(page, {
      key: `episode:${series.id}:${series.episode.id}`, kind: 'episode', id: series.episode.id, title: series.episode.title,
      seriesId: series.id, seriesTitle: series.name, season: series.episode.season, episode: series.episode.number,
    })
    await expect(time(page)).toBeVisible()
    return series.id
  }

  test('of an episode announces the next one, which can be cancelled', async ({ page, app, desktop }) => {
    test.slow()
    desktop.stream = { answer: 'plays', durationSec: CLIP_SECONDS }
    await signIn(page, app.provider.url, 'demo-episode')
    const seriesId = await playEpisode(page)
    await expect(page.locator('.player-subtitle')).toContainText('S1 É1')
    await jumpToEnd(page)
    await expect(page.getByRole('heading', { name: 'Épisode suivant' })).toBeVisible()
    await expect(page.getByText('Lecture dans 5 s', { exact: true })).toBeVisible()
    await shoot(page, 'next-episode')
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'Épisode terminé' })).toBeVisible()
    await page.waitForTimeout(5_500)
    expect(desktop.opened.filter(({ startAt }) => startAt === 0)).toHaveLength(1)
    await button(page, "Lire l'épisode suivant").click()
    await expect(page.locator('.player-subtitle')).toContainText('S1 É2')

    // Left alone, the third one starts by itself.
    await expect(time(page)).toBeVisible()
    await jumpToEnd(page)
    await expect(page.getByText(/^Lecture dans \d s$/)).toBeVisible()
    await expect(page.locator('.player-subtitle')).toContainText(/S1 É3|S2 É1/, { timeout: 12_000 })
    await button(page, 'Retour (Échap)').click()
    await expect(navigation(page)).toBeVisible()
    expect(seriesId).toBeTruthy()
  })

  test('of an episode only offers the next one when the setting is off', async ({ page, app, desktop }) => {
    desktop.stream = { answer: 'plays', durationSec: CLIP_SECONDS }
    await signIn(page, app.provider.url, 'demo-manual')
    await page.evaluate(() => {
      const stores = document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia._s
      ;(stores.get('preferences') as unknown as { update(values: object): void }).update({ autoPlayNext: false })
    })
    const seriesId = await playEpisode(page)
    await jumpToEnd(page)
    await expect(page.getByRole('heading', { name: 'Épisode terminé' })).toBeVisible()
    await button(page, 'Retour à la série').click()
    await expect(page).toHaveURL(new RegExp(`#/series/${seriesId}\\?saison=1$`))
  })
})

test.describe('the window', () => {
  test('closing it during playback keeps the position', async ({ page, app, desktop }) => {
    await signIn(page, app.provider.url, 'demo-close')
    await playFilm(page)
    await page.getByRole('slider', { name: 'Position dans la vidéo' }).focus()
    for (let press = 0; press < 12; press++) await page.keyboard.press('PageUp')
    await expect(time(page)).toHaveText(/12:0\d \/ 45:00$/)
    await expect.poll(() => desktop.opened.at(-1)?.startAt).toBeGreaterThanOrEqual(720)
    await expect(button(page, 'Mettre en pause')).toBeVisible()
    await expect(time(page)).toHaveText(/12:0[1-9] \/ 45:00$/)
    await button(page, 'Fermer ZkPlayer').click()
    await expect.poll(() => desktop.isClosed).toBe(true)
    const kept = await keptPosition(page, 'movie:100001')
    expect(kept).toBeGreaterThanOrEqual(720)
    expect(kept).toBeLessThan(740)

    // At the next launch, the film goes on from there.
    await page.reload()
    await expect(navigation(page)).toBeVisible()
    await catalogReady(page)
    desktop.stream = { answer: 'plays', delayMs: 1_500 }
    await play(page, film())
    await expect(page.getByText(/Reprise à 12:/).first()).toBeVisible()
    await expect.poll(() => desktop.opened.at(-1)?.startAt).toBe(Math.floor(kept))
  })

  test('its title bar answers during playback and behind every dialog', async ({ page, app, desktop }) => {
    desktop.ffmpeg = { ...desktop.ffmpeg, available: false, phase: 'idle' }
    desktop.update = { version: '9.0.0', body: 'Corrections' }
    await signIn(page, app.provider.url, 'demo-title')
    const minimize = async () => {
      const before = desktop.commands.filter(({ name }) => name === 'window_minimize').length
      await button(page, 'Réduire').click()
      await expect.poll(() => desktop.commands.filter(({ name }) => name === 'window_minimize').length).toBe(before + 1)
    }
    await button(page, 'Préparer').click()
    await button(page, /Préparation du lecteur/).click()
    const setup = page.getByRole('dialog', { name: 'Préparation du lecteur' })
    await expect(setup).toBeVisible()
    await minimize()
    await expect(setup).toBeVisible()
    await page.keyboard.press('Escape')
    await button(page, 'Voir les nouveautés').click()
    await expect(page.getByRole('dialog', { name: 'ZkPlayer 9.0.0 est disponible' })).toBeVisible()
    await minimize()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await playFilm(page)
    await minimize()
    await button(page, 'Agrandir ou restaurer').click()
    await button(page, 'Options').click()
    await minimize()
    // Still reachable from the player.
    await button(page, /Préparation du lecteur/).click()
    await expect(setup).toBeVisible()
    await button(page, 'Fermer ZkPlayer').click()
    await expect.poll(() => desktop.isClosed).toBe(true)
  })
})

// ---------------------------------------------------------------- preparing the player

test.describe('preparing the player', () => {
  const missing = { available: false, version: null, phase: 'idle', downloadedBytes: 0, totalBytes: 0, error: null } as const

  test('is only offered once signed in, and goes on in the background', async ({ page, app, desktop }) => {
    desktop.ffmpeg = { ...missing }
    await page.goto('/')
    await expect(page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')).toBeVisible()
    await expect.poll(() => desktop.commands.some(({ name }) => name === 'get_ffmpeg_status')).toBe(true)
    await expect(page.getByText(/Préparer le lecteur/)).toBeHidden()

    await signIn(page, app.provider.url, 'demo-setup')
    await expect(page.getByText(/Préparer le lecteur, 120 Mo à télécharger/)).toBeVisible()
    expect(desktop.commands.some(({ name }) => name === 'ensure_ffmpeg')).toBe(false)
    await expectAccessible(page)
    await button(page, 'Préparer').click()
    await expect(page.getByText(/Préparer le lecteur, 120 Mo/)).toBeHidden()
    Object.assign(desktop.ffmpeg, { phase: 'downloading', downloadedBytes: 59.5 * MB, totalBytes: 119 * MB })
    await button(page, 'Préparation du lecteur, 44 %').click()
    const dialog = page.getByRole('dialog', { name: 'Préparation du lecteur' })
    await expect(dialog.getByText('59,5 Mo sur 119,0 Mo')).toBeVisible()
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Téléchargement' })).toHaveAttribute('aria-current', 'step')
    await expectAccessible(page)
    Object.assign(desktop.ffmpeg, { phase: 'extracting' })
    await expect(dialog.getByRole('listitem').filter({ hasText: 'Ouverture des fichiers' })).toHaveAttribute('aria-current', 'step')
    await dialog.getByRole('button', { name: 'Continuer en arrière-plan' }).click()
    await expect(dialog).toBeHidden()
    desktop.finishFfmpeg()
    await expect(page.getByText('Le lecteur est prêt')).toBeVisible()
    await expect(button(page, /Préparation du lecteur/)).toBeHidden()
    expect(desktop.commands.filter(({ name }) => name === 'ensure_ffmpeg')).toHaveLength(1)
  })

  test('is not asked again after "Plus tard", but a video that needs it still offers it', async ({ page, app, desktop }) => {
    desktop.ffmpeg = { ...missing }
    await signIn(page, app.provider.url, 'demo-later')
    await button(page, 'Plus tard').click()
    await expect(page.getByText(/Préparer le lecteur/)).toBeHidden()
    await page.reload()
    await expect(navigation(page)).toBeVisible()
    await catalogReady(page)
    await expect(page.getByText(/Préparer le lecteur/)).toBeHidden()

    desktop.stream = { answer: 'unsupported' }
    await play(page, film())
    await expect(page.getByText("Le lecteur n'est pas prêt")).toBeVisible({ timeout: 20_000 })
    await expectAccessible(page)
    await button(page, 'Préparer le lecteur').click()
    await expect(page.getByRole('dialog', { name: 'Préparation du lecteur' })).toBeVisible()
    await page.keyboard.press('Escape')
    // Once ready, the video starts by itself.
    desktop.stream = { answer: 'plays' }
    desktop.finishFfmpeg()
    await expect(time(page)).toBeVisible()
  })

  test('explains a failure, and starts again', async ({ page, app, desktop }) => {
    desktop.ffmpeg = { ...missing }
    await signIn(page, app.provider.url, 'demo-setup-fails')
    await button(page, 'Préparer').click()
    await expect(button(page, /Préparation du lecteur/)).toBeVisible()
    await expect.poll(() => desktop.commands.some(({ name }) => name === 'ensure_ffmpeg')).toBe(true)
    desktop.failFfmpeg('Le téléchargement ne répond plus.')
    await expect(page.getByText("La préparation du lecteur n'a pas abouti.")).toBeVisible()
    await button(page, 'Détails').click()
    const dialog = page.getByRole('dialog', { name: "La préparation n'a pas abouti" })
    await expect(dialog.getByText('Le téléchargement ne répond plus.')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Réessayer' }).click()
    await expect(page.getByRole('dialog', { name: 'Préparation du lecteur' })).toBeVisible()
    await expect.poll(() => desktop.commands.filter(({ name }) => name === 'ensure_ffmpeg').length).toBe(2)
    desktop.finishFfmpeg()
    await expect(page.getByRole('dialog', { name: 'Le lecteur est prêt' })).toBeVisible()
  })
})

// ---------------------------------------------------------------- updates

const NOTES = '## Nouveautés\n\n- **Lecteur** plus rapide\n- Voir [le site](https://example.com/x)\n\n<script>alert(1)</script>'

test.describe('updates', () => {
  test('are announced, explained, downloaded, then installed', async ({ page, app, desktop }) => {
    desktop.update = { version: '9.0.0', body: NOTES }
    await signIn(page, app.provider.url, 'demo-update')
    await expect(page.getByText('Nouvelle version disponible : ZkPlayer 9.0.0')).toBeVisible()
    await button(page, 'Voir les nouveautés').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'ZkPlayer 9.0.0 est disponible' })).toBeVisible()
    await expect(dialog.getByRole('heading', { name: 'Nouveautés' })).toBeVisible()
    await expect(dialog.getByText('Lecteur plus rapide', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Voir le site', { exact: true })).toBeVisible()
    await expectAccessible(page)

    await dialog.getByRole('button', { name: 'Télécharger' }).click()
    await expect.poll(() => desktop.commands.some(({ name }) => name === 'plugin:updater|download')).toBe(true)
    await desktop.downloadProgress(20 * MB, 80 * MB)
    await expect(dialog.getByText('25 %')).toBeVisible()
    await expect(dialog.getByText('20,0 Mo sur 80,0 Mo')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Continuer en arrière-plan' }).click()
    await expect(button(page, 'Mise à jour, 25 %')).toBeVisible()

    await playFilm(page)
    await button(page, 'Mise à jour, 25 %').click()
    await desktop.finishDownload()
    await expect(dialog.getByRole('heading', { name: 'ZkPlayer 9.0.0 est prêt à être installé' })).toBeVisible()
    await expect(dialog.getByText('ZkPlayer va se fermer, puis se rouvrir.')).toBeVisible()
    await expectAccessible(page)
    expect(desktop.commands.some(({ name }) => name === 'plugin:updater|install')).toBe(false)
    await dialog.getByRole('button', { name: 'Redémarrer' }).click()
    await expect.poll(() => desktop.hasRestarted).toBe(true)
    // What was playing is not lost.
    expect(await keptPosition(page, 'movie:100001')).toBeGreaterThanOrEqual(0)
  })

  test('that fail can be tried again or left for later', async ({ page, app, desktop }) => {
    desktop.update = { version: '9.0.0', body: '', install: 'fails' }
    await signIn(page, app.provider.url, 'demo-update-fails')
    await button(page, 'Voir les nouveautés').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Télécharger' }).click()
    await expect.poll(() => desktop.commands.filter(({ name }) => name === 'plugin:updater|download').length).toBe(1)
    desktop.failDownload()
    await expect(dialog.getByText('Le téléchargement a échoué. Vérifiez votre connexion, puis réessayez.')).toBeVisible()
    await expectAccessible(page)
    await dialog.getByRole('button', { name: 'Réessayer' }).click()
    await expect.poll(() => desktop.commands.filter(({ name }) => name === 'plugin:updater|download').length).toBe(2)
    await desktop.finishDownload()
    await dialog.getByRole('button', { name: 'Redémarrer' }).click()
    await expect(dialog.getByText("L'installation n'a pas démarré.")).toBeVisible()
    await dialog.getByRole('button', { name: 'Plus tard' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText("La mise à jour n'a pas abouti.")).toBeVisible()
    await button(page, 'Masquer ce message').click()
    await expect(page.getByText("La mise à jour n'a pas abouti.")).toBeHidden()
  })

  test('an installation that never answers does not lock the window', async ({ page, app, desktop }) => {
    desktop.update = { version: '9.0.0', body: 'Corrections', install: 'hangs' }
    await signIn(page, app.provider.url, 'demo-update-hangs')
    await button(page, 'Voir les nouveautés').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'Télécharger' }).click()
    await expect.poll(() => desktop.commands.some(({ name }) => name === 'plugin:updater|download')).toBe(true)
    await desktop.finishDownload()
    await dialog.getByRole('button', { name: 'Redémarrer' }).click()
    await expect(dialog.getByRole('heading', { name: 'Installation de ZkPlayer 9.0.0' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await navigation(page).getByRole('link', { name: 'Films' }).click()
    await expect(page).toHaveURL(/#\/films$/)
  })

  test('asked for from the settings open the window at once', async ({ page, app, desktop }) => {
    await signIn(page, app.provider.url, 'demo-update-settings')
    await expect.poll(() => desktop.commands.some(({ name }) => name === 'plugin:updater|check')).toBe(true)
    await follow(page, '/reglages')
    desktop.update = { version: '9.0.0', body: 'Corrections' }
    await button(page, 'Vérifier maintenant').click()
    await expect(page.getByRole('dialog', { name: 'ZkPlayer 9.0.0 est disponible' })).toBeVisible()
  })
})

// ---------------------------------------------------------------- sizes

const LONG = 'Les très longues aventures du gardien de phare et de sa collection de cartes marines, version restaurée non censurée [MULTI] 2160p'
const ARABIC = 'حكايات البحر الطويلة جدا في الليالي الشتوية الباردة'

for (const viewport of SIZES) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    test('the player and its dialogs fit the window and are accessible', async ({ page, app, desktop }) => {
      test.slow()
      const { width } = viewport
      desktop.update = { version: '9.0.0', body: Array.from({ length: 30 }, (_, index) => `- Changement numéro ${index + 1}`).join('\n') }
      desktop.ffmpeg = { ...desktop.ffmpeg, available: false, phase: 'idle' }
      desktop.stream = { answer: 'plays', delayMs: 2_500, audioTracks: [{ index: 1, language: 'fre' }, { index: 2, language: 'eng' }] }
      await signIn(page, app.provider.url, `demo-player-${width}`)
      await shoot(page, `${width}-banner`)
      await button(page, 'Préparer').click()
      Object.assign(desktop.ffmpeg, { phase: 'downloading', downloadedBytes: 50 * MB, totalBytes: 119 * MB })
      await button(page, /Préparation du lecteur, \d\d %/).click()
      await expectNoOverflow(page)
      await expectAccessible(page)
      await shoot(page, `${width}-setup`)
      await page.keyboard.press('Escape')
      desktop.finishFfmpeg()
      await button(page, 'Voir les nouveautés').click()
      await expect(page.getByRole('button', { name: 'Télécharger' })).toBeInViewport({ ratio: 1 })
      await expectNoOverflow(page)
      await expectAccessible(page)
      await shoot(page, `${width}-update`)
      await page.keyboard.press('Escape')

      for (const scale of ['normal', 'large']) {
        await page.evaluate((value) => { document.documentElement.dataset.scale = value }, scale)
        const name = scale === 'large' ? `${width}-large` : `${width}`
        desktop.stream.answer = 'plays'
        await play(page, { ...film(scale === 'large' ? '100002' : '100001'), title: LONG, poster: 'http://127.0.0.1:9/broken.jpg' })
        await expect(page.getByText("Réception de l'image…")).toBeVisible()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await shoot(page, `${name}-opening`)
        await expect(time(page)).toBeVisible()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await shoot(page, `${name}-playing`)
        await button(page, 'Options').click()
        // The menu scrolls when the window is low and the text large.
        await page.keyboard.press('End')
        await expect(page.getByRole('menuitem', { name: 'Ouvrir dans VLC' })).toBeInViewport({ ratio: 1 })
        await expectAccessible(page)
        await shoot(page, `${name}-options`)
        await page.keyboard.press('Escape')

        await play(page, { ...channel((await firstChannels(page))[scale === 'large' ? 1 : 0]), title: ARABIC })
        await expect(page.getByText('Connexion au serveur…')).toBeVisible()
        await shoot(page, `${name}-channel-opening`)
        await expect(title(page)).toBeInViewport()
        await button(page, 'Chaînes du dossier').click()
        await expect(page.locator('.player-channels [aria-current="true"]')).toBeInViewport()
        await expectNoOverflow(page)
        await expectAccessible(page)
        await shoot(page, `${name}-channels`)
        await page.keyboard.press('Escape')

        desktop.stream = { ...desktop.stream, answer: 'refused' }
        await page.keyboard.press('PageDown')
        await expect(page.getByText('Votre fournisseur refuse la lecture')).toBeVisible()
        await expect(button(page, 'Réessayer')).toBeInViewport({ ratio: 1 })
        await expectNoOverflow(page)
        await expectAccessible(page)
        await shoot(page, `${name}-failure`)
      }
    })
  })
}
