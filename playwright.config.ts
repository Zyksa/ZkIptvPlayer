import { defineConfig, devices } from '@playwright/test'
import { basename } from 'node:path'

// Run with `npm run test:e2e`, see tests/e2e/run.mjs to test another build folder.
// There is no `webServer`: each worker starts its own servers, see tests/e2e/fixtures.ts.
const dist = process.env.ZKPLAYER_TEST_DIST || 'dist'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: `test-results/${basename(dist)}`,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1366, height: 768 },
    locale: 'fr-FR',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium' }],
})
