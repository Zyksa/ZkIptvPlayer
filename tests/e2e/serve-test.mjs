// @ts-check
// Serves a build with the simulated VLC and the fake provider, on free ports.
//   npm run serve:test
//   node tests/e2e/serve-test.mjs --dist dist-c1 --port 15010 --provider-port 15011 --vlc missing
// Build into another folder with: npx vite build --outDir dist-c1

import { fail, printSummary, readOptions, startTestApp } from './harness.mjs'

const options = readOptions()
try {
  const app = await startTestApp(options)
  printSummary(app.url, app.provider.url, options.vlcMode)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
