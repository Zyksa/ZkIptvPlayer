// @ts-check
// Downloads a new version, then hands it to install.ps1, which checks it, stops this server,
// replaces its files and starts it again. Only for the published archive, under Windows.

import { spawn as spawnProcess } from 'node:child_process'
import { once } from 'node:events'
import { createWriteStream, statSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

/** @import { UpdateStatus } from '../src/contracts/platform' */
/** @typedef {Omit<UpdateStatus, 'version'>} Progress */
/** @typedef {ReturnType<typeof createUpdater>} Updater */

const RELEASES_URL = 'https://github.com/Zyksa/ZkIptvPlayer/releases'

/**
 * Starts the PowerShell that runs install.ps1, and ends with its exit code. Node stops its children with it, except
 * the `detached` ones, but without a console Windows PowerShell ends at once: this one is stopped, the one it starts is not.
 */
const START_INSTALLER = "$p = Start-Process (Join-Path $PSHOME 'powershell.exe') $env:ZKPLAYER_INSTALL -WindowStyle Hidden -PassThru; "
  + '[void]$p.Handle; $p.WaitForExit(); exit $p.ExitCode'

/** @param {string} path */
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** A preview such as "2.1.0-beta" counts as the version it prepares. @param {string} candidate @param {string} current */
export function isNewerVersion(candidate, current) {
  const [next, now] = [candidate, current].map((version) => version.split('-')[0])
  return next.localeCompare(now, 'en', { numeric: true }) > 0
}

/**
 * @param {string} url
 * @param {string} file
 * @param {AbortSignal} signal
 * @param {(ratio: number | null) => void} [onProgress]
 */
async function save(url, file, signal, onProgress = () => {}) {
  const response = await fetch(url, { signal })
  if (!response.ok || !response.body) throw new Error(`réponse ${response.status}`)
  const total = Number(response.headers.get('content-length'))
  let received = 0
  const body = /** @type {AsyncIterable<Uint8Array>} */ (/** @type {unknown} */ (response.body))
  async function* read() {
    for await (const chunk of body) {
      received += chunk.length
      onProgress(total > 0 ? Math.min(1, received / total) : null)
      yield chunk
    }
  }
  await pipeline(read, createWriteStream(file), { signal })
}

/**
 * @param {object} options
 * @param {number} options.port Where install.ps1 finds this server, and starts the next one.
 * @param {URL} [options.root] Folder that holds server/.
 * @param {string} [options.releasesUrl]
 * @param {NodeJS.Platform} [options.platform]
 * @param {(command: string, args: string[], options: import('node:child_process').SpawnOptions) => import('node:events').EventEmitter} [options.spawn]
 */
export function createUpdater({
  port,
  root = new URL('../', import.meta.url),
  releasesUrl = RELEASES_URL,
  platform = process.platform,
  spawn = spawnProcess,
}) {
  const app = fileURLToPath(root)
  const installDir = resolve(app, '..')
  const installer = join(app, 'install.ps1')
  /** @type {Progress} */
  let status = { phase: 'idle', progress: null }
  /** @type {AbortController | null} */
  let download = null

  /** @param {string} archive */
  async function install(archive) {
    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    // No path holds a double quote under Windows.
    const install = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${installer}" -Update -InstallDir "${installDir}" -Archive "${archive}" -Port ${port}`
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', START_INSTALLER], {
      stdio: 'ignore', windowsHide: true, env: { ...process.env, ZKPLAYER_INSTALL: install },
      // Elsewhere than in the folder it replaces.
      cwd: homedir(),
    })
    const [code] = await once(child, 'exit')
    // After a success, this server is stopped and never gets here.
    throw new Error(`install.ps1 s'est arrêté (${code})`)
  }

  /** @param {string} version @param {AbortSignal} signal */
  async function run(version, signal) {
    const folder = await mkdtemp(join(tmpdir(), 'ZkPlayer-'))
    try {
      const name = `ZkPlayer-web-${version}-windows-x64.zip`
      const from = `${releasesUrl}/download/v${version}`
      await save(`${from}/SHA256SUMS`, join(folder, 'SHA256SUMS'), signal)
      await save(`${from}/${name}`, join(folder, name), signal, (progress) => {
        if (!signal.aborted) status = { phase: 'downloading', progress }
      })
      signal.throwIfAborted()
      status = { phase: 'installing', progress: null }
      await install(join(folder, name))
    } finally {
      // After a success, install.ps1 does it.
      await rm(folder, { recursive: true, force: true }).catch(() => {})
    }
  }

  return {
    /** False for a copy of the Git repository, and outside Windows. */
    available: platform === 'win32' && [installer, join(app, 'version.json'), join(installDir, 'ZkPlayer.cmd')].every(isFile),

    status: () => status,

    /** Does nothing when an update is under way. @param {string} version */
    start(version) {
      if (status.phase === 'downloading' || status.phase === 'installing') return
      const mine = new AbortController()
      download = mine
      status = { phase: 'downloading', progress: 0 }
      run(version, mine.signal).catch((error) => {
        if (mine.signal.aborted) return
        console.error('La mise à jour a échoué :', error instanceof Error ? error.message : error)
        status = { phase: 'failed', progress: null }
      })
    },

    /** Too late once the installation has begun. */
    cancel() {
      if (status.phase !== 'downloading') return
      download?.abort()
      status = { phase: 'idle', progress: null }
    },
  }
}
