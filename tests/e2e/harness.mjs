// @ts-check
// Shared by dev-test.mjs, serve-test.mjs and the Playwright tests.

import { randomInt } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { DEFAULT_PORT, startServer } from '../../server/web-server.mjs'
import { PASSWORD, startFakeProvider } from '../fixtures/fake-provider.mjs'
import { VLC_MODES, createSimulatedVlc } from '../fixtures/simulated-vlc.mjs'

/** @import { SimulatedVlcMode } from '../fixtures/simulated-vlc.mjs' */

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

/** @param {string} message @returns {never} */
export function fail(message) {
  console.error(message)
  process.exit(1)
}

/** @param {number} port */
async function isFree(port) {
  const probe = createServer().listen(port, '127.0.0.1')
  try {
    await once(probe, 'listening')
  } catch {
    return false
  }
  probe.close()
  await once(probe, 'close')
  return true
}

/** @type {Set<number>} */
const given = new Set()

/**
 * Below the ports that the system lends to outgoing connections: with one of those, a browser that runs in parallel
 * could take it before the server listens, or while a test has stopped it.
 * @returns {Promise<number>}
 */
async function findFreePort() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const port = randomInt(20_000, 32_000)
    if (given.has(port) || !(await isFree(port))) continue
    given.add(port)
    return port
  }
  throw new Error('Aucun port libre.')
}

/** @param {number} [wanted] Without it, a free port. @returns {Promise<number>} */
export async function choosePort(wanted) {
  if (wanted === undefined) return findFreePort()
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > 65_535) throw new Error(`Port invalide : ${wanted}`)
  if (wanted === DEFAULT_PORT) throw new Error(`Le port ${DEFAULT_PORT} est réservé à l'application installée.`)
  if (!(await isFree(wanted))) throw new Error(`Le port ${wanted} est déjà utilisé.`)
  return wanted
}

/** Options common to dev:test and serve:test. */
export function readOptions() {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      'provider-port': { type: 'string' },
      dist: { type: 'string', default: 'dist' },
      vlc: { type: 'string', default: 'ok' },
    },
  })
  const vlcMode = VLC_MODES.find((mode) => mode === values.vlc)
  if (!vlcMode) return fail(`--vlc accepte : ${VLC_MODES.join(', ')}`)
  /** @param {string | undefined} value */
  const toPort = (value) => (value === undefined ? undefined : Number(value))
  return { port: toPort(values.port), providerPort: toPort(values['provider-port']), dist: values.dist, vlcMode }
}

/** @param {{ providerPort?: number, vlcMode?: SimulatedVlcMode }} [options] */
export async function startFixtures({ providerPort, vlcMode } = {}) {
  const provider = await startFakeProvider({ port: await choosePort(providerPort) })
  const vlc = createSimulatedVlc({ mode: vlcMode })
  return { provider, vlc }
}

/**
 * Serves a build with the real local server, the simulated VLC and the fake provider.
 * @param {{ dist?: string, port?: number, providerPort?: number, vlcMode?: SimulatedVlcMode }} [options]
 */
export async function startTestApp({ dist = 'dist', port, providerPort, vlcMode } = {}) {
  const distDir = resolve(ROOT, dist)
  if (!existsSync(join(distDir, 'index.html'))) {
    throw new Error(`Aucune interface construite dans « ${dist} ». Lancez d'abord : npx vite build --outDir ${dist}`)
  }
  const appPort = await choosePort(port)
  const { provider, vlc } = await startFixtures({ providerPort, vlcMode })
  const listen = async () => {
    const started = startServer({ port: appPort, open: false, vlc, distDir, checkUpdates: false })
    await once(started, 'listening')
    return started
  }
  /** @type {Awaited<ReturnType<typeof listen>> | null} */
  let server = await listen()

  /** The user closes the window of ZkPlayer. As in real life, what VLC was playing is no longer known afterwards. */
  async function stopServer() {
    if (!server) return
    const stopping = server
    server = null
    const closed = once(stopping, 'close')
    stopping.close()
    stopping.closeAllConnections()
    await closed
  }
  return {
    url: `http://localhost:${appPort}`,
    provider,
    vlc,
    stopServer,
    /** Starts it again at the same address. Does nothing when it is running. */
    async restartServer() {
      server ??= await listen()
    },
    async close() {
      await Promise.all([stopServer(), provider.close()])
    },
  }
}

/** @param {string} appUrl @param {string} providerUrl @param {string} vlcMode */
export function printSummary(appUrl, providerUrl, vlcMode) {
  console.log(`  Application      ${appUrl}
  Fournisseur      ${providerUrl}  (utilisateur « demo », mot de passe « ${PASSWORD} »)
  VLC simulé       ${vlcMode}
`)
}
