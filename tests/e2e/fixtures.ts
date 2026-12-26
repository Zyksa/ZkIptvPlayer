// Import `test` and `expect` from here, not from @playwright/test.
//
// `app` is one local server, one simulated VLC and one fake provider per worker:
//   app.provider.url, app.provider.setFailure('demo-a', 'offline')
//   app.vlc.setMode('missing'), app.vlc.advance(600), app.vlc.closeWindow()
//   app.stopServer(), app.restartServer()
// Failures and usernames are described in tests/fixtures/fake-provider.mjs,
// VLC modes in tests/fixtures/simulated-vlc.mjs.
//
// Every test also fails when a request leaves this machine, or when the password of the
// fake provider shows up in the address of a page or in the console.

import { test as base, expect } from '@playwright/test'
import { PASSWORD } from '../fixtures/fake-provider.mjs'
import { startTestApp } from './harness.mjs'

type TestApp = Awaited<ReturnType<typeof startTestApp>>

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export const test = base.extend<{ guard: void }, { app: TestApp }>({
  app: [async ({}, use) => {
    const app = await startTestApp({ dist: process.env.ZKPLAYER_TEST_DIST })
    await use(app)
    await app.close()
  }, { scope: 'worker' }],

  baseURL: async ({ app }, use) => use(app.url),

  /** Set up before the first page: nothing that a test does escapes it. */
  guard: [async ({ context, app }, use) => {
    const outside: string[] = []
    await context.route((url) => !LOOPBACK.has(url.hostname), (route) => {
      outside.push(new URL(route.request().url()).hostname)
      return route.abort()
    })

    const leaks: string[] = []
    const inspect = (where: string, text: string) => {
      if (text.includes(PASSWORD)) leaks.push(`${where}: ${text}`)
    }
    context.on('console', (message) => {
      inspect('console', message.text())
      inspect('console, address of the source', message.location().url)
    })
    context.on('weberror', (error) => inspect('page error', String(error.error())))
    // Moves inside the application count too, since each one stays in the browser history.
    context.on('page', (page) => page.on('framenavigated', (frame) => inspect('address', frame.url())))

    // A failed test may have left it stopped.
    await app.restartServer()
    app.vlc.setMode('ok')
    app.vlc.dispose()
    await use()
    expect(outside, 'requests sent outside this machine').toEqual([])
    expect(leaks, 'password shown').toEqual([])
  }, { auto: true }],
})

export { expect }
