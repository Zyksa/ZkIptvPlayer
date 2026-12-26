// @ts-check
// Vite dev server with the simulated VLC and the fake provider, on free ports.
//   npm run dev:test
//   node tests/e2e/dev-test.mjs --port 15020 --provider-port 15021 --vlc missing

import { createServer } from 'vite'
import { createApiHandler } from '../../server/web-server.mjs'
import { ROOT, choosePort, fail, printSummary, readOptions, startFixtures } from './harness.mjs'

const options = readOptions()
try {
  const port = await choosePort(options.port)
  const { provider, vlc } = await startFixtures(options)
  const handleApi = createApiHandler({ vlc })
  const server = await createServer({
    root: ROOT,
    // Own dependency cache: two dev servers would overwrite each other's.
    cacheDir: `node_modules/.vite-test/${port}`,
    server: { port },
    plugins: [{
      name: 'zkplayer-simulated-api',
      // Runs before the API of vite.config.ts and answers every /api call, so the real VLC is out of reach.
      enforce: 'pre',
      configureServer({ middlewares }) {
        middlewares.use((req, res, next) => {
          handleApi(req, res).then((handled) => { if (!handled) next() }).catch(next)
        })
      },
    }],
  })
  await server.listen()
  printSummary(`http://127.0.0.1:${port}`, provider.url, options.vlcMode)
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
