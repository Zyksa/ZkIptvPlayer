import type { BrowserContext, Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { SETTINGS_V1, openV1Playlist, openV1Xtream, watchedV1, writeV1 } from '../fixtures/v1-storage'
import { expect, test } from './fixtures'
import { LONG_SERIES, expectOnScreen, heading, navigation, watchConsole } from './watch-steps'

const HOUR = 3_600_000
const main = (page: Page) => page.getByRole('main')
const link = (page: Page, name: string) => main(page).getByRole('link', { name })
const goTo = (page: Page, name: string) => navigation(page).getByRole('link', { name }).click()
const action = (page: Page, name: string) => main(page).getByRole('button', { name, exact: true })
const accountMenu = (page: Page, name: string) => page.getByRole('button', { name }).and(page.locator('[aria-haspopup="menu"]'))

watchConsole()

/** Everything the browser keeps for this address, by place, as text. */
async function everythingKept(page: Page, context: BrowserContext): Promise<Record<string, string>> {
  const kept = await page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const places: Record<string, unknown> = {
      localStorage: { ...localStorage },
      sessionStorage: { ...sessionStorage },
      history: [location.href, history.state, ...(window as unknown as { navigation: { entries(): { url: string; getState(): unknown }[] } })
        .navigation.entries().map((entry) => [entry.url, entry.getState()])],
      window: [document.title, window.name],
    }
    for (const { name } of await indexedDB.databases()) {
      const database = await done(indexedDB.open(name!))
      for (const storeName of database.objectStoreNames) {
        const store = database.transaction(storeName).objectStore(storeName)
        places[`IndexedDB ${name}/${storeName}`] = [await done(store.getAllKeys()), await done(store.getAll())]
      }
      database.close()
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      places[`Cache Storage ${name}`] = await Promise.all((await cache.keys()).map(async (request) => [request.url, await (await cache.match(request))?.text()]))
    }
    return Object.fromEntries(Object.entries(places).map(([place, value]) => [place, JSON.stringify(value)]))
  })
  return { ...kept, cookies: JSON.stringify(await context.cookies()) }
}

/** Where each secret was found: "password in localStorage". */
async function findSecrets(page: Page, context: BrowserContext, secrets: Record<string, string>): Promise<string[]> {
  const kept = await everythingKept(page, context)
  return Object.entries(secrets).flatMap(([name, secret]) => {
    const forms = [secret, encodeURIComponent(secret), btoa(secret).replace(/=+$/, '')]
    return Object.entries(kept).filter(([, text]) => forms.some((form) => text.includes(form))).map(([place]) => `${name} in ${place}`)
  })
}

/** Console and addresses of the whole visit. */
function recordVisit(page: Page) {
  const seen: string[] = []
  page.on('console', (message) => seen.push(message.text()))
  page.on('framenavigated', (frame) => seen.push(frame.url()))
  return seen
}

async function signOutAndErase(page: Page, account: string) {
  await accountMenu(page, account).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await page.getByRole('checkbox', { name: 'Effacer aussi mes données' }).check()
  await page.getByRole('button', { name: 'Se déconnecter et effacer mes données' }).click()
  await expect(page.getByRole('heading', { name: 'Connectez votre abonnement' })).toBeVisible()
}

/** Nothing is left at once, nor after coming back. */
async function expectNoTrace(page: Page, context: BrowserContext, secrets: Record<string, string>, visit: string[]) {
  await expect.poll(() => findSecrets(page, context, secrets)).toEqual([])
  await page.reload()
  await expect(page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')).toBeFocused()
  expect(await findSecrets(page, context, secrets)).toEqual([])
  for (const [name, secret] of Object.entries(secrets)) expect(visit.filter((text) => text.includes(secret)), `${name} in the console or in an address`).toEqual([])
}

test('an Xtream user of version 1 finds everything again, then leaves without a trace', async ({ page, app, context }) => {
  test.slow()
  const username = 'demo-version1'
  const now = Date.now()
  const v1 = await openV1Xtream(app.provider.url, username)
  const episodes = await v1.episodes(Number(LONG_SERIES.id))
  const lastEpisode = episodes[4 * 50 + 4]
  // Watched in the browser, where version 1 only knew which episode had been started.
  const startedOnly = (await v1.episodes(100_004))[10]
  const [film, seenFilm, channel, series] = [v1.movie(100_001, 6_300), v1.movie(100_006, 6_300), v1.live(12), v1.series(Number(LONG_SERIES.id))]
  await writeV1(page, app.url, {
    zkplayer_auth_session: v1.session,
    zkplayer_favorites: [series, film, channel],
    zkplayer_custom_folders_v1: [
      { id: crypto.randomUUID(), name: 'Soirées', items: [series, v1.movie(100_009)], createdAt: now - 90 * HOUR, updatedAt: now - 80 * HOUR },
      { id: crypto.randomUUID(), name: 'À trier', items: [], createdAt: now - 70 * HOUR, updatedAt: now - 70 * HOUR },
    ],
    zkplayer_continue_watching: [
      watchedV1(lastEpisode, 760.4, 2_700, now - HOUR),
      watchedV1(film, 1_210.8, 6_300, now - 2 * HOUR),
      watchedV1(episodes[4 * 50 + 3], 2_690, 2_700, now - 3 * HOUR),
      watchedV1(seenFilm, 6_290, 6_300, now - 4 * HOUR),
    ],
    zkplayer_series_progress_v1: {
      [LONG_SERIES.id]: { mediaId: lastEpisode.id, seasonNum: 5 },
      100_004: { mediaId: startedOnly.id, seasonNum: startedOnly.seasonNum },
    },
    zkplayer_settings: { ...SETTINGS_V1, hardwareAcceleration: false, seekStepSeconds: 30, bufferSizeMb: 128, autoPlayNextEpisode: false },
  })
  const visit = recordVisit(page)

  await test.step('opens signed in, with what was being watched', async () => {
    await page.goto('/')
    await expect(accountMenu(page, username)).toBeVisible()
    await expect(heading(page)).toHaveText('Accueil')
    const resume = main(page).getByRole('region', { name: 'Reprendre' })
    await expect(resume.getByRole('listitem').filter({ hasText: LONG_SERIES.title })).toContainText(/S5 É5.*Reste 32 min/)
    await expect(resume.getByRole('listitem').filter({ hasText: film.title })).toContainText('Reste 1 h 25')
    await expect(resume.getByRole('listitem').filter({ hasText: 'Les Chroniques' })).toContainText('S2 É3')
    await expect(resume).not.toContainText(seenFilm.title)
    await expect(main(page).getByRole('region', { name: 'Chaînes favorites' })).toContainText(channel.title)
  })

  await test.step('favourites, folders and history are complete', async () => {
    await goTo(page, 'Ma liste')
    for (const { title } of [series, film]) await expect(link(page, title)).toBeVisible()
    await expect(main(page).getByRole('list', { name: 'Favoris' }).getByRole('listitem')).toHaveCount(3)
    await expect(main(page)).toContainText(channel.title)
    await link(page, 'Dossiers').click()
    await expect(link(page, 'À trier')).toBeVisible()
    await link(page, 'Soirées').click()
    await expect(main(page).getByText('2 éléments')).toBeVisible()
    await expect(link(page, v1.movie(100_009).title)).toBeVisible()
    await goTo(page, 'Ma liste')
    await link(page, 'Historique').click()
    for (const title of [LONG_SERIES.title, film.title, seenFilm.title]) await expect(link(page, title)).toBeVisible()
  })

  await test.step('settings are the same', async () => {
    await page.goto('/#/reglages')
    await expect(page.getByRole('switch', { name: 'Utiliser la carte graphique' })).not.toBeChecked()
    await expect(page.getByRole('switch', { name: 'Enchaîner les épisodes' })).not.toBeChecked()
    await expect(page.getByLabel('Avancer ou reculer de').locator('option:checked')).toHaveText('30 secondes')
    await expect(page.getByLabel('Réserve de lecture').locator('option:checked')).toHaveText('Longue')
  })

  await test.step('the series goes on where it was left', async () => {
    await goTo(page, 'Séries')
    await link(page, LONG_SERIES.title).click()
    await expectOnScreen(action(page, 'Reprendre S5 É5 à 12 min'))
    await expect(main(page).getByRole('button', { name: /^S5 É4, / })).toHaveAccessibleDescription(/Vu/)
    const before = app.vlc.requests.length
    await action(page, 'Reprendre S5 É5 à 12 min').click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
    const { queue, startAt, options } = app.vlc.requests[before]
    expect(queue.map(({ url }) => url)).toEqual([lastEpisode.streamUrl])
    expect(startAt).toBe(760)
    expect(options.hardwareDecoding).toBe(false)
    await page.getByRole('button', { name: 'Arrêter la lecture' }).click()
  })

  await test.step('leaves nothing behind', async () => {
    const secrets = { password: PASSWORD, username, address: new URL(app.provider.url).host }
    // What the search has to be able to find.
    expect(await findSecrets(page, context, secrets)).toEqual(expect.arrayContaining(['password in localStorage', 'username in localStorage', 'address in localStorage']))
    await signOutAndErase(page, username)
    await expectNoTrace(page, context, secrets, visit)
  })
})

test('a playlist user of version 1 finds everything again, then leaves without a trace', async ({ page, app, context }) => {
  test.slow()
  const username = 'demo-oldlist'
  const now = Date.now()
  const v1 = await openV1Playlist(`${app.provider.url}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus&output=ts`, 'Salon')
  const [news, film, episode] = [v1.live('/hls/infos/'), v1.movie('/100001.mkv'), v1.series('/1000020205.mkv')]
  // Version 1 cut the title at the first comma, inside an attribute.
  expect(news.title).not.toBe('Infos, sport, météo')
  expect(episode.title).toBe(`${LONG_SERIES.title} S05E05`)
  await writeV1(page, app.url, {
    zkplayer_auth_session: v1.session,
    zkplayer_favorites: [film, news, episode],
    zkplayer_custom_folders_v1: [{ id: crypto.randomUUID(), name: 'Soirées', items: [film], createdAt: now, updatedAt: now }],
    zkplayer_continue_watching: [watchedV1(episode, 760, 2_700, now - HOUR), watchedV1(film, 1_210, 6_300, now - 2 * HOUR)],
    zkplayer_series_progress_v1: {},
    zkplayer_settings: SETTINGS_V1,
  }, v1.catalog)
  const secrets = { password: PASSWORD, username, address: new URL(app.provider.url).host }
  expect(await findSecrets(page, context, secrets)).toContain('password in IndexedDB zkplayer_catalog_cache/catalogs')
  const visit = recordVisit(page)

  await test.step('opens signed in, with what was being watched', async () => {
    await page.goto('/')
    await expect(accountMenu(page, 'Salon')).toBeVisible()
    const resume = main(page).getByRole('region', { name: 'Reprendre' })
    await expect(resume.getByRole('listitem').filter({ hasText: LONG_SERIES.title })).toContainText(/S5 É5.*Reste 32 min/)
    await expect(resume.getByRole('listitem').filter({ hasText: film.title })).toContainText('Reste 1 h 25')
    // The old copy of the playlist held the password in every address.
    await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name))).not.toContain('zkplayer_catalog_cache')
  })

  await test.step('favourites and folders lead to the same contents', async () => {
    await goTo(page, 'Ma liste')
    const favourites = main(page).getByRole('list', { name: 'Favoris' })
    await expect(favourites.getByRole('listitem')).toHaveCount(3)
    await expect(favourites).not.toContainText("n'est plus proposé")
    const before = app.vlc.requests.length
    await favourites.getByRole('button', { name: 'Infos, sport, météo', exact: true }).click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 1)
    expect(app.vlc.requests[before].queue[0].url).toBe(news.streamUrl)
    await link(page, 'Dossiers').click()
    await link(page, 'Soirées').click()
    await link(page, film.title).click()
    await expect(action(page, 'Reprendre à 20 min')).toBeVisible()
    await goTo(page, 'Ma liste')
    await link(page, LONG_SERIES.title).click()
    await action(page, 'Reprendre S5 É5 à 12 min').click()
    await expect.poll(() => app.vlc.requests.length).toBe(before + 2)
    const { queue, startAt } = app.vlc.requests[before + 1]
    expect(queue[0].url).toBe(episode.streamUrl)
    expect(startAt).toBe(760)
    // Chaining was on: the following ones come with it.
    expect(queue.length).toBeGreaterThan(1)
    await page.getByRole('button', { name: 'Arrêter la lecture' }).click()
  })

  await test.step('leaves nothing behind', async () => {
    await signOutAndErase(page, 'Salon')
    await expectNoTrace(page, context, secrets, visit)
  })
})
