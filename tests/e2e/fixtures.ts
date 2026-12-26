// Import `test` and `expect` from here, not from @playwright/test.
//
// `app` is one local server, one simulated VLC and one fake provider per worker:
//   app.provider.url, app.provider.setFailure('demo-a', 'offline')
//   app.vlc.setMode('missing'), app.vlc.advance(600), app.vlc.closeWindow()
// Failures and usernames are described in tests/fixtures/fake-provider.mjs,
// VLC modes in tests/fixtures/simulated-vlc.mjs.

import { test as base, expect } from '@playwright/test'
import { startTestApp } from './harness.mjs'

type TestApp = Awaited<ReturnType<typeof startTestApp>>

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
// index.html still loads its font from Google. Remove this once fonts are bundled.
const TOLERATED = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])

export const test = base.extend<{ loopbackOnly: void }, { app: TestApp }>({
  app: [async ({}, use) => {
    const app = await startTestApp({ dist: process.env.ZKPLAYER_TEST_DIST })
    await use(app)
    await app.close()
  }, { scope: 'worker' }],

  baseURL: async ({ app }, use) => use(app.url),

  /** Blocks every request that leaves the machine, and fails the test that made it. */
  loopbackOnly: [async ({ context, app }, use) => {
    const blocked: string[] = []
    await context.route((url) => !LOOPBACK.has(url.hostname), (route) => {
      const { hostname } = new URL(route.request().url())
      if (!TOLERATED.has(hostname)) blocked.push(hostname)
      return route.abort()
    })
    app.vlc.setMode('ok')
    app.vlc.dispose()
    await use()
    expect(blocked, 'requests sent outside this machine').toEqual([])
  }, { auto: true }],
})

export { expect }
