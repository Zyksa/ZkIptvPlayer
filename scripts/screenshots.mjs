// Takes the screenshots of the documentation again:
//   npm run screenshots [-- --only home,series]
// Builds the interface, serves it with the fake provider and the simulated VLC of the tests, and
// writes docs/images/*.webp. Needs Chromium once: npx playwright install chromium

import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { ROOT, startTestApp } from '../tests/e2e/harness.mjs'
import { PASSWORD } from '../tests/fixtures/fake-provider.mjs'
import { MOVIES, PROGRAMS, SERIES, SHOWCASE_USERNAME } from '../tests/fixtures/showcase.mjs'

const OUT = join(ROOT, 'docs/images')
const DIST = 'dist-screenshots'
const VIEWPORT = { width: 1280, height: 800 }
const MAX_TOTAL_BYTES = 1_000_000
const FIRST_ID = 100_001

const SHOTS = ['connect', 'home', 'series', 'movies', 'live', 'search']
const { values } = parseArgs({ options: { only: { type: 'string', default: SHOTS.join(',') } } })
const wanted = values.only.split(',')
const unknown = wanted.filter((name) => !SHOTS.includes(name))
if (unknown.length > 0) {
  console.error(`Captures inconnues : ${unknown.join(', ')}. Choix possibles : ${SHOTS.join(', ')}`)
  process.exit(1)
}

const idOf = (list, title) => {
  const index = list.findIndex((work) => work.title === title)
  if (index < 0) throw new Error(`« ${title} » n'est plus dans tests/fixtures/showcase.mjs`)
  return FIRST_ID + index
}

/** Nothing moves any more, and every picture is there. */
async function settle(page) {
  await page.mouse.move(0, 0)
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.images].filter((image) => image.loading !== 'lazy').map((image) => image.decode().catch(() => {})))
  })
  await page.waitForLoadState('networkidle')
}

/** Playwright only writes PNG and JPEG: Chromium turns the first into WebP, five times smaller. */
async function save(page, converter, name) {
  if (!wanted.includes(name)) return
  await settle(page)
  const png = await page.screenshot({ animations: 'disabled' })
  const webp = await converter.evaluate(async (source) => {
    const image = new Image()
    image.src = `data:image/png;base64,${source}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    canvas.getContext('2d').drawImage(image, 0, 0)
    return canvas.toDataURL('image/webp', 0.9).split(',')[1]
  }, png.toString('base64'))
  const file = join(OUT, `${name}.webp`)
  writeFileSync(file, Buffer.from(webp, 'base64'))
  console.log(`  docs/images/${name}.webp  ${Math.round(statSync(file).size / 1000)} ko`)
}

async function takeAll(app, page, converter) {
  const main = page.getByRole('main')
  const playback = page.getByRole('region', { name: 'Lecture en cours' })
  const open = (address) => page.goto(`${app.url}/#${address}`)

  /** Plays the content of the page, then moves on in VLC. */
  async function watch(button, seconds) {
    await button.click()
    await playback.getByText('Lecture dans VLC').waitFor()
    app.vlc.advance(seconds)
    // The interface asks VLC for its position every few seconds.
    const minutes = Math.floor(seconds / 60)
    await playback.getByText(new RegExp(`^0?${minutes}:\\d\\d /`)).waitFor()
  }
  const watchMovie = async (title, seconds) => {
    await open(`/films/${idOf(MOVIES, title)}`)
    await watch(main.getByRole('button', { name: /^Lire/ }).first(), seconds)
  }

  await page.goto(app.url)
  await main.getByRole('textbox').first().waitFor()
  await save(page, converter, 'connect')

  await main.getByRole('textbox').first()
    .fill(`${app.provider.url}/get.php?username=${SHOWCASE_USERNAME}&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await page.getByRole('navigation', { name: 'Votre catalogue' }).waitFor()

  await watchMovie('Le Labyrinthe de craie', 1_900)
  await watchMovie('Vent d’ouest', 1_120)
  await open(`/series/${idOf(SERIES, 'Ligne de crête')}`)
  await main.getByRole('tab', { name: 'Saison 2' }).click()
  await watch(main.getByRole('button', { name: /Versant nord/ }).first(), 860)
  await open('/tv')
  const hearts = main.getByRole('button', { name: 'Ajouter aux favoris' })
  await hearts.first().waitFor()
  for (const index of [0, 1, 2, 3, 5]) {
    // The button only takes a click once the mouse is over the channel.
    await hearts.nth(index).hover({ force: true })
    await hearts.nth(index).click()
  }

  // Clears the notifications of these clicks. The playback goes on: the local server follows it.
  await open('/')
  await page.reload()
  await playback.getByText('Lecture dans VLC').waitFor()
  await main.getByRole('heading', { name: 'Chaînes favorites' }).waitFor()
  await save(page, converter, 'home')

  await open(`/series/${idOf(SERIES, 'Ligne de crête')}`)
  await main.getByRole('tab', { name: 'Saison 2', selected: true }).waitFor()
  await save(page, converter, 'series')

  await open('/films')
  await main.getByRole('link', { name: MOVIES[0].title }).first().waitFor()
  await save(page, converter, 'movies')

  await open('/tv')
  await main.getByText(PROGRAMS[0]).first().waitFor()
  await save(page, converter, 'live')

  // A word that finds channels and films together.
  await open('/recherche?q=nuit')
  await main.getByRole('link', { name: 'Cargo de nuit' }).first().waitFor()
  await main.locator('.ui-skeleton').first().waitFor({ state: 'detached' })
  await save(page, converter, 'search')
}

mkdirSync(OUT, { recursive: true })
let app
let browser
try {
  console.log('Construction de l\'interface...')
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', DIST, '--logLevel', 'warn'], { cwd: ROOT, stdio: 'inherit' })
  app = await startTestApp({ dist: DIST })
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: VIEWPORT, locale: 'fr-FR', timezoneId: 'Europe/Paris', reducedMotion: 'reduce' })
  await takeAll(app, await context.newPage(), await browser.newPage())
} finally {
  await browser?.close()
  await app?.close()
  rmSync(join(ROOT, DIST), { recursive: true, force: true })
}

const total = readdirSync(OUT).reduce((sum, name) => sum + statSync(join(OUT, name)).size, 0)
console.log(`Total : ${Math.round(total / 1000)} ko`)
if (total > MAX_TOTAL_BYTES) {
  console.error('Les images dépassent 1 Mo : réduisez-les avant de les enregistrer dans Git.')
  process.exit(1)
}
