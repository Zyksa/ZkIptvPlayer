// @ts-check
// Measures the web mode against its objectives, in a real browser. Build first:
//   npx vite build --outDir dist && node tests/perf/measure.mjs
//   node tests/perf/measure.mjs --dist dist-perf --runs 9
//
// Not part of the continuous integration: a time depends on the machine and on what else it is doing. Each time is
// the median of several tries, after one that does not count. Uses the 200,000 titles of the "huge" account of the
// fake provider. Exits with 1 when an objective is missed.

import { mkdtemp, rm } from 'node:fs/promises'
import { cpus, tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { startTestApp } from '../e2e/harness.mjs'
import { PASSWORD } from '../fixtures/fake-provider.mjs'

/** @import { BrowserContext, Page } from '@playwright/test' */

const { values: options } = parseArgs({ options: { dist: { type: 'string', default: 'dist' }, runs: { type: 'string', default: '7' } } })
const runs = Math.max(1, Number(options.runs) || 7)
const DESKTOP = { width: 1366, height: 768 }
const SMALL = { width: 900, height: 600 }
const SLOW_MS = 180_000

/** @type {{ mesure: string, objectif: string, résultat: string, atteint: string }[]} */
const table = []
let isMissed = false
/** @param {string} mesure @param {string} objectif @param {string} résultat @param {boolean | null} isReached null: for information. */
function report(mesure, objectif, résultat, isReached) {
  if (isReached === false) isMissed = true
  table.push({ mesure, objectif, résultat, atteint: isReached === null ? '-' : isReached ? 'oui' : 'NON' })
}
/** @param {number[]} times */
function summary(times) {
  const sorted = [...times].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  /** @param {number} ms */
  const text = (ms) => ms.toFixed(ms < 100 ? 1 : 0)
  return { median, text: `${text(median)} ms (de ${text(sorted[0])} à ${text(sorted[sorted.length - 1])}, ${times.length} essais)` }
}
/** The first try, which warms everything up, is left out. @param {(index: number) => Promise<number>} attempt */
async function repeat(attempt) {
  await attempt(-1)
  /** @type {number[]} */
  const times = []
  for (let index = 0; index < runs; index++) times.push(await attempt(index))
  return times
}

/** @param {Page} page @param {string} server @param {string} username */
async function signIn(page, server, username) {
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur').fill(`${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await page.getByRole('navigation', { name: 'Navigation principale' }).waitFor({ timeout: SLOW_MS })
}
/** The three sections are on screen, and kept for the next launch. @param {Page} page */
async function waitForCatalog(page) {
  await page.waitForFunction(() => document.querySelectorAll('.home-count strong').length === 3, null, { timeout: SLOW_MS })
  await page.waitForFunction(async () => {
    /** @type {IDBDatabase} */
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('zkplayer')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const count = await new Promise((resolve) => {
      const request = database.transaction('catalogs').objectStore('catalogs').count()
      request.onsuccess = () => resolve(request.result)
    })
    database.close()
    return count === 3
  }, null, { timeout: SLOW_MS, polling: 500 })
}

/** Films entirely visible, under the bar of the list. @param {Page} page @returns {Promise<number>} */
const wholeFilms = (page) => page.evaluate(() => {
  const top = document.querySelector('.catalog-bar')?.getBoundingClientRect().bottom ?? 0
  const bottom = document.querySelector('main')?.getBoundingClientRect().bottom ?? 0
  return [...document.querySelectorAll('.catalog-list .media-cell')].filter((cell) => {
    const box = cell.getBoundingClientRect()
    return box.height > 0 && box.top >= top && box.bottom <= bottom
  }).length
})
/** @param {Page} page */
const cardCount = (page) => page.evaluate(() => document.querySelectorAll('.media-cell').length)

/** Scrolls far, and gives the largest number of cards seen on the way. @param {Page} page */
async function scrollFar(page) {
  await page.getByRole('main').hover()
  let most = 0
  for (let turn = 0; turn < 60; turn++) {
    await page.mouse.wheel(0, 4_000)
    // Two images, so that the list has followed.
    await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
    most = Math.max(most, await cardCount(page))
  }
  const last = await page.locator('.catalog-list .media-cell').last().getAttribute('data-index')
  return { most, last: Number(last) }
}

const app = await startTestApp({ dist: options.dist })
const profile = await mkdtemp(join(tmpdir(), 'zkplayer-measure-'))
/** Each launch is a new browser on the same profile, as after a restart of the computer. @returns {Promise<BrowserContext>} */
const launch = () => chromium.launchPersistentContext(profile, { viewport: DESKTOP, locale: 'fr-FR' })

try {
  // ---------------------------------------------------------------- first use
  console.log('Première utilisation…')
  let context = await launch()
  let page = await context.newPage()
  await page.goto(app.url)
  let gestures = 0
  gestures += 1 // Pastes the message of the provider and presses Enter.
  await signIn(page, app.provider.url, 'demo-first-use')
  const channel = page.getByRole('region', { name: 'En direct maintenant' }).getByRole('button', { name: /^Canal Horizon/ }).first()
  await channel.waitFor()
  gestures += 1 // Chooses something on the first screen.
  await channel.click()
  await page.getByRole('region', { name: 'Lecture en cours' }).getByText('Lecture dans VLC').waitFor()
  if (app.vlc.requests.length !== 1) throw new Error('VLC should have been asked once')
  report('Étapes avant la première lecture', '3', `${gestures + 1} : installer (compté, non rejoué), se connecter, choisir`, gestures + 1 <= 3)

  // ---------------------------------------------------------------- films on screen
  const bar = page.getByRole('region', { name: 'Lecture en cours' })
  await bar.getByRole('button', { name: 'Arrêter la lecture' }).click()
  await bar.waitFor({ state: 'hidden' })
  for (const [viewport, wanted] of /** @type {const} */ ([[DESKTOP, 12], [SMALL, 6]])) {
    await page.setViewportSize(viewport)
    await page.goto(`${app.url}/#/films`)
    // Opened in this size, not resized: the cards of the previous size would be counted.
    await page.reload()
    await page.locator('.catalog-list .media-cell').first().waitFor()
    const films = await wholeFilms(page)
    report(`Films entiers visibles à ${viewport.width}×${viewport.height}`, `${wanted}`, `${films}`, films >= wanted)
  }
  await page.evaluate(() => { localStorage.clear() })
  await context.close()

  // ---------------------------------------------------------------- 200,000 titles
  console.log('Téléchargement de 200 000 titres…')
  context = await launch()
  page = await context.newPage()
  await page.goto(app.url)
  await signIn(page, app.provider.url, 'huge-measure')
  await waitForCatalog(page)

  console.log('Recherche…')
  for (const [text, label] of [['phare', 'un mot fréquent'], ['le', 'deux lettres'], ['serie sans fn', 'avec une faute de frappe']]) {
    const times = await repeat(() => page.evaluate(async (asked) => {
      const container = /** @type {any} */ (document.querySelector('#app'))
      const catalog = container.__vue_app__.config.globalProperties.$pinia._s.get('catalog')
      const startedAt = performance.now()
      await catalog.search({ text: asked, limitPerKind: 200 })
      return performance.now() - startedAt
    }, text))
    const { median, text: result } = summary(times)
    // The objective is about a frequent search; the others are there to compare.
    const isMain = text === 'phare'
    report(`Recherche dans 200 000 titres, ${label} (« ${text} »)`, isMain ? '< 100 ms' : '-', result, isMain ? median < 100 : null)
  }
  {
    const field = page.getByRole('searchbox', { name: 'Rechercher' })
    const words = ['phare', 'orage', 'jardin', 'hiver']
    const times = await repeat(async (index) => {
      const word = words[(index + words.length) % words.length]
      await page.evaluate((wanted) => {
        const state = /** @type {any} */ (window)
        const look = () => {
          const card = document.querySelector('[data-search-results] [data-index="0"]')
          if (card?.textContent?.toLowerCase().includes(wanted)) state.shownAfter = performance.now() - state.typedAt
          else requestAnimationFrame(look)
        }
        state.shownAfter = null
        document.addEventListener('input', () => { state.typedAt = performance.now(); look() }, { once: true, capture: true })
      }, word)
      await field.fill(word)
      return Number(await (await page.waitForFunction(() => /** @type {any} */ (window).shownAfter)).jsonValue())
    })
    report('De la dernière lettre tapée au premier résultat affiché', '-', `${summary(times).text}, dont 150 ms d'attente voulue`, null)
  }

  // ---------------------------------------------------------------- cards kept in the page
  console.log('Défilement…')
  for (const layout of ['grille', 'liste']) {
    await page.goto(`${app.url}/#/films`)
    await page.locator('.catalog-list .media-cell').first().waitFor()
    if (layout === 'liste') await page.getByRole('button', { name: 'Afficher en liste' }).click()
    const { most, last } = await scrollFar(page)
    if (last < 500) throw new Error(`The list has not moved far enough: ${last}`)
    report(`Cartes dans la page après un long défilement, en ${layout}`, '< 200', `${most} au plus, jusqu'au film n° ${last + 1}`, most < 200)
  }
  await page.getByRole('button', { name: 'Afficher en grille' }).click()
  await context.close()

  // ---------------------------------------------------------------- next launches
  console.log('Lancements suivants…')
  for (const [address, selector, label] of [
    ['#/films', '.catalog-list .media-cell a', 'liste des films'],
    ['#/', '.home-count:nth-child(3) strong', "nombres de l'accueil"],
  ]) {
    const times = await repeat(async () => {
      const again = await launch()
      try {
        const opened = await again.newPage()
        await opened.addInitScript((wanted) => {
          const look = () => {
            const box = document.querySelector(wanted)?.getBoundingClientRect()
            if (box && box.height > 0) /** @type {any} */ (window).shownAt = performance.now()
            else requestAnimationFrame(look)
          }
          requestAnimationFrame(look)
        }, selector)
        await opened.goto(`${app.url}/${address}`)
        // Counted from the start of the navigation.
        return Number(await (await opened.waitForFunction(() => /** @type {any} */ (window).shownAt, null, { timeout: SLOW_MS })).jsonValue())
      } finally {
        await again.close()
      }
    })
    const { median, text } = summary(times)
    report(`Catalogue de 200 000 titres visible au deuxième lancement (${label})`, '< 1 s', text, median < 1_000)
  }
  const downloads = app.provider.requests.filter(({ username, action }) => username === 'huge-measure' && action === 'get_vod_streams').length
  if (downloads !== 1) throw new Error(`The catalog was downloaded ${downloads} times: the next launches did not use the kept one`)
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

console.log(`\n${cpus()[0].model.trim()}, ${cpus().length} fils, Node ${process.version}. Temps : médiane de ${runs} essais.`)
console.table(Object.fromEntries(table.map(({ mesure, ...rest }) => [mesure, rest])))
process.exitCode = isMissed ? 1 : 0
