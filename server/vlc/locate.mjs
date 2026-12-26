// @ts-check
// Finds VLC without ever starting it.

import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'

const REGISTRY_KEY = 'HKLM\\SOFTWARE\\VideoLAN\\VLC'
const REGISTRY_TIMEOUT_MS = 3_000

/** @typedef {{ installDir: string, version: string | null }} RegistryEntry */
/** @typedef {{ path: string, version: string | null }} VlcLocation */

/** @param {string} output Text printed by `reg query`. @returns {RegistryEntry | null} */
export function parseRegistry(output) {
  /** @param {string} name */
  const value = (name) => new RegExp(`^\\s*${name}\\s+REG_SZ\\s+(.+?)\\s*$`, 'm').exec(output)?.[1] ?? null
  const installDir = value('InstallDir')
  return installDir ? { installDir, version: value('Version') } : null
}

/**
 * reg.exe writes in the code page of its console, which lacks most characters of a folder name.
 * chcp.com switches that console, hidden and of its own, to UTF-8.
 * @param {string} key @param {32 | 64} view
 */
export async function queryRegistry(key, view) {
  const system32 = path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
  const command = `""${system32}\\chcp.com" 65001 >nul & "${system32}\\reg.exe" query "${key}" /reg:${view}"`
  const { stdout } = await promisify(execFile)(path.win32.join(system32, 'cmd.exe'), ['/d', '/s', '/c', command], {
    timeout: REGISTRY_TIMEOUT_MS,
    windowsHide: true,
    windowsVerbatimArguments: true,
  })
  return stdout
}

/** @param {32 | 64} view @returns {Promise<RegistryEntry | null>} */
async function readWindowsRegistry(view) {
  try {
    return parseRegistry(await queryRegistry(REGISTRY_KEY, view))
  } catch {
    // reg.exe fails when the key does not exist: VLC may still be in a usual folder.
    return null
  }
}

/** @param {string} file */
function isExistingFile(file) {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

/**
 * @param {object} [options]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {NodeJS.Platform} [options.platform]
 * @param {(view: 32 | 64) => Promise<RegistryEntry | null>} [options.readRegistry]
 * @param {(file: string) => boolean} [options.isFile]
 * @returns {Promise<VlcLocation | null>} The version is only known for a VLC found in the registry.
 */
export async function locateVlc({
  env = process.env,
  platform = process.platform,
  readRegistry = readWindowsRegistry,
  isFile = isExistingFile,
} = {}) {
  const windows = platform === 'win32'
  const { join, isAbsolute, delimiter } = windows ? path.win32 : path.posix
  const executable = windows ? 'vlc.exe' : 'vlc'

  const override = env.ZKPLAYER_VLC_PATH
  if (override && isFile(override)) return { path: override, version: null }

  if (windows) {
    for (const view of /** @type {const} */ ([64, 32])) {
      const entry = await readRegistry(view)
      const file = entry && join(entry.installDir, executable)
      if (entry && file && isFile(file)) return { path: file, version: entry.version }
    }
  }

  const usual = windows
    ? [env.ProgramFiles, env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)']
        .flatMap((root) => (root ? [join(root, 'VideoLAN', 'VLC', executable)] : []))
    : platform === 'darwin'
      ? ['/Applications/VLC.app/Contents/MacOS/VLC']
      : []
  // Windows names it "Path". Resolving it here rather than in spawn() skips the
  // current folder, where Windows would look first.
  const searched = (env.PATH ?? env.Path ?? '')
    .split(delimiter)
    .map((folder) => folder.replace(/^"|"$/g, ''))
    .filter((folder) => isAbsolute(folder))
    .map((folder) => join(folder, executable))

  const found = [...usual, ...searched].find(isFile)
  return found ? { path: found, version: null } : null
}
