import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { expect, test } from './fixtures'

test('opens on the connection page', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: /se connecter/i })).toBeVisible()
  await expect(page.locator('input[type="password"]')).toBeVisible()
})

test('signs in to the fake provider', async ({ page, app }) => {
  await page.goto('/')
  const [server, username] = [page.locator('input[type="text"]').nth(0), page.locator('input[type="text"]').nth(1)]
  await server.fill(app.provider.url)
  await username.fill('demo-signin')
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: /se connecter/i }).click()
  await expect(page.locator('input[type="password"]')).toBeHidden()
  await expect.poll(() => app.provider.requests.filter((request) => request.username === 'demo-signin').map((request) => request.action))
    .toContain('get_live_streams')
})
