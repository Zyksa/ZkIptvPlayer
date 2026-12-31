// Builds the archive of the web version for Windows, which runs without Node, npm or build:
//   node scripts/package-web.mjs [--out dist-web]
// writes ZkPlayer-web-<version>-windows-x64.zip and SHA256SUMS.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))

// To update: copy the line of the archive from https://nodejs.org/dist/v<version>/SHASUMS256.txt
const NODE_NAME = 'node-v24.24.0-win-x64'
const NODE_URL = `https://nodejs.org/dist/v24.24.0/${NODE_NAME}.zip`
const NODE_SHA256 = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Downloads a file, unless it is already there with the expected checksum. */
export async function fetchVerified(url, expected, file, fetch = globalThis.fetch) {
  if (existsSync(file) && sha256(readFileSync(file)) === expected) return
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${url}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const actual = sha256(bytes)
  if (actual !== expected) throw new Error(`Empreinte inattendue pour ${url}\n  attendue : ${expected}\n  reçue    : ${actual}`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}

/**
 * Windows ships this one. The `tar` of Git, often first in PATH, cannot write ZIP files.
 * Only give it relative names: it fails on paths outside the ANSI code page.
 */
const tar = (cwd, ...args) => execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), args, { cwd, stdio: 'inherit' })

/** cmd.exe misreads long scripts that only have LF line ends. */
const toWindowsText = (file) => readFileSync(file, 'utf8').replace(/\r?\n/g, '\r\n')

function copyServer(target) {
  const source = join(ROOT, 'server')
  cpSync(source, target, {
    recursive: true,
    filter: (path) => (statSync(path).isDirectory() ? basename(path) !== 'testing' : path.endsWith('.mjs')),
  })
}

async function packageWeb(outDir) {
  if (process.platform !== 'win32') throw new Error('L\'archive se construit sous Windows.')
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const nodeArchive = join(ROOT, 'node_modules/.cache/zkplayer', `${NODE_NAME}.zip`)
  await fetchVerified(NODE_URL, NODE_SHA256, nodeArchive)

  const work = mkdtempSync(join(tmpdir(), 'zkplayer-package-'))
  try {
    const root = join(work, 'ZkPlayer')
    for (const folder of ['app', 'runtime']) mkdirSync(join(root, folder), { recursive: true })

    const vite = join(ROOT, 'node_modules/vite/bin/vite.js')
    execFileSync(process.execPath, [vite, 'build', '--outDir', join(root, 'app/dist'), '--emptyOutDir'], { cwd: ROOT, stdio: 'inherit' })
    copyServer(join(root, 'app/server'))
    writeFileSync(join(root, 'app/version.json'), JSON.stringify({ version }) + '\n')
    copyFileSync(join(ROOT, 'packaging/windows/zkplayer.ico'), join(root, 'app/zkplayer.ico'))
    for (const script of ['install.ps1', 'uninstall.ps1']) copyFileSync(join(ROOT, 'packaging/windows', script), join(root, 'app', script))

    copyFileSync(nodeArchive, join(work, 'node.zip'))
    tar(work, '-xf', 'node.zip', `${NODE_NAME}/node.exe`, `${NODE_NAME}/LICENSE`)
    copyFileSync(join(work, NODE_NAME, 'node.exe'), join(root, 'runtime/node.exe'))
    copyFileSync(join(work, NODE_NAME, 'LICENSE'), join(root, 'runtime/LICENSE-node.txt'))

    writeFileSync(join(root, 'ZkPlayer.cmd'), toWindowsText(join(ROOT, 'packaging/windows/ZkPlayer.cmd')))
    // Older versions of Notepad need the byte order mark to show accents.
    writeFileSync(join(root, 'LISEZ-MOI.txt'), '\ufeff' + toWindowsText(join(ROOT, 'packaging/windows/LISEZ-MOI.txt')))
    copyFileSync(join(ROOT, 'LICENSE'), join(root, 'LICENSE'))

    const name = `ZkPlayer-web-${version}-windows-x64.zip`
    const archive = join(outDir, name)
    tar(work, '-a', '-cf', name, 'ZkPlayer')
    mkdirSync(outDir, { recursive: true })
    copyFileSync(join(work, name), archive)
    writeFileSync(join(outDir, 'SHA256SUMS'), `${sha256(readFileSync(archive))}  ${name}\n`)
    const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    console.log(`${archive}\n${files.length} fichiers, ${(statSync(archive).size / 1e6).toFixed(1)} Mo`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { out: { type: 'string', default: join(ROOT, 'dist-web') } } })
  await packageWeb(resolve(values.out))
}
