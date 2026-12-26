// Steps shared by the tests of the home page, of the film and series pages and of "Ma liste".

import AxeBuilder from '@axe-core/playwright'
import type { Locator, Page } from '@playwright/test'
import type { SavedMedia } from '../../src/contracts'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'

export const SIZES = [{ width: 1366, height: 768 }, { width: 900, height: 600 }, { width: 360, height: 740 }]

/** 20 seasons of 50 episodes, 45 minutes each. */
export const LONG_SERIES = { id: '100002', title: 'La Série sans fin' }
export const EPISODE_SECONDS = 2_700

export const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' })
export const heading = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 })
export const toast = (page: Page, text: string | RegExp) => page.getByRole('status').filter({ hasText: text })
export const undo = (page: Page) => page.getByRole('button', { name: 'Annuler', exact: true }).last()

export async function signIn(page: Page, server: string, username: string, sections = 3) {
  await page.goto('/')
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur')
    .fill(`${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible()
  // Channels, films and series are there.
  await expect(page.getByRole('navigation', { name: 'Votre catalogue' }).locator('strong')).toHaveCount(sections)
}

interface VueContainer extends Element {
  __vue_app__: { config: { globalProperties: {
    $router: { push(address: string): Promise<unknown> }
    $pinia: { _s: Map<string, Record<string, (...args: unknown[]) => unknown>> }
  } } }
}

/** Follows a link that is not on screen. */
export async function follow(page: Page, address: string) {
  await page.evaluate(async (to) => {
    await document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$router.push(to)
  }, address)
}

/** Prepares what the test is not about. */
export async function callStore(page: Page, store: string, method: string, ...args: unknown[]) {
  await page.evaluate(([name, action, values]) => {
    void document.querySelector<VueContainer>('#app')!.__vue_app__.config.globalProperties.$pinia._s.get(name)![action](...values)
  }, [store, method, args] as const)
}

export function episode(season: number, number: number): SavedMedia {
  const id = String(Number(LONG_SERIES.id) * 10_000 + (season - 1) * 50 + number)
  return {
    key: `episode:${LONG_SERIES.id}:${id}`, kind: 'episode', id, title: `Épisode ${number}`,
    seriesId: LONG_SERIES.id, seriesTitle: LONG_SERIES.title, season, episode: number,
  }
}
export const media = (kind: 'live' | 'movie' | 'series', id: string, title: string): SavedMedia => ({ key: `${kind}:${id}`, kind, id, title })

export async function expectAccessible(page: Page) {
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
  // A spinner turns until the answer comes: its animation is never finished.
  await page.evaluate(() => Promise.allSettled(document.getAnimations()
    .filter(({ effect }) => effect?.getComputedTiming().iterations !== Infinity).map(({ finished }) => finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([])
}

export async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
}

/** Whole, and not under the bars: without scrolling anything. */
export async function expectOnScreen(target: Locator) {
  await expect(target).toBeInViewport({ ratio: 0.99 })
  // The top bar and the season bar are above the content: something of the row itself has to be on top.
  await expect.poll(() => target.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect()
    const above = document.elementFromPoint(left + width / 2, top + height / 2)
    return above !== null && (element.contains(above) || above.contains(element))
  })).toBe(true)
}

/** Nothing secret in the console, and no error in it either. */
export function watchConsole() {
  test.beforeEach(({ page }) => {
    page.on('console', (message) => {
      expect.soft(message.text(), 'console').not.toMatch(new RegExp(PASSWORD))
      // A failed request is written by the browser itself.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) expect.soft(message.text(), 'console').toBe('')
    })
    page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
  })
}
