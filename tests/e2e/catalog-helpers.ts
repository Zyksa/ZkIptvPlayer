import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect } from './fixtures'

export const SIZES = [{ width: 1366, height: 768 }, { width: 900, height: 600 }, { width: 360, height: 740 }]

export const navigation = (page: Page) => page.getByRole('navigation', { name: 'Navigation principale' })
export const searchField = (page: Page) => page.getByRole('searchbox', { name: 'Rechercher' })
/** The scrolling element of the shell. */
export const scrollTop = (page: Page) => page.evaluate(() => document.querySelector('main')!.scrollTop)

/** Nothing secret may reach the console nor the address, and no error may go unnoticed. */
export function watchPage(page: Page) {
  const secret = new RegExp(PASSWORD)
  page.on('console', (message) => {
    expect.soft(message.text(), 'console').not.toMatch(secret)
    // Missing posters and failed requests are written there by the browser itself.
    if (['error', 'warning'].includes(message.type())) expect.soft(message.text(), 'console').toMatch(/Failed to load resource/)
  })
  page.on('pageerror', (error) => expect.soft(error.message, 'page error').toBe(''))
  page.on('framenavigated', (frame) => expect.soft(frame.url(), 'address').not.toMatch(secret))
}

export async function signIn(page: Page, server: string, username: string, address = '/') {
  await page.goto(address)
  await page.getByLabel('Collez le lien ou le message reçu de votre fournisseur').fill(`${server}/get.php?username=${username}&password=${PASSWORD}&type=m3u_plus`)
  await page.keyboard.press('Enter')
  await expect(navigation(page)).toBeVisible({ timeout: 20_000 })
}

/** Replaces what the provider answers to one request: `get_vod_streams`, `get_series_categories`… */
export async function answer(page: Page, action: string, json: unknown) {
  await page.route('**/api/fetch', (route) => {
    const { url } = route.request().postDataJSON() as { url: string }
    return url.includes(`action=${action}`) ? route.fulfill({ json }) : route.fallback()
  })
}

export async function expectAccessible(page: Page) {
  // A colour measured in the middle of a transition is not a colour of the interface.
  await page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)) }))
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map(({ finished }) => finished)))
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`)).toEqual([])
}

export async function expectNoOverflow(page: Page) {
  expect(await page.evaluate(() => {
    const main = document.querySelector('main')!
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, main.scrollWidth - main.clientWidth)
  })).toBeLessThanOrEqual(0)
}
