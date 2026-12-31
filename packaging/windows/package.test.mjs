// Tests of the published archive, of its launcher and of its installer.
//   node scripts/package-web.mjs && npm run test:package
//
// Everything happens in a temporary folder, on free ports: no test may use the
// default locations of install.ps1 and uninstall.ps1, which are the real Desktop,
// the real Start menu and the registry. Those that need them only run on GitHub.

import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { choosePort } from '../../tests/e2e/harness.mjs'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
const ARCHIVE_NAME = `ZkPlayer-web-${version}-windows-x64.zip`
const ARCHIVE = join(resolve(ROOT, process.env.ZKPLAYER_PACKAGE_DIR ?? 'dist-web'), ARCHIVE_NAME)
if (!existsSync(ARCHIVE)) throw new Error(`${ARCHIVE} est introuvable. Lancez d'abord : node scripts/package-web.mjs`)

const INSTALL = join(ROOT, 'packaging/windows/install.ps1')
const SHORT_INSTALL = join(ROOT, 'install.ps1')
const UNINSTALL = join(ROOT, 'packaging/windows/uninstall.ps1')
const SYSTEM32 = join(process.env.SystemRoot, 'System32')
const POWERSHELL = join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe')

// Outside the ANSI code page of any single Windows: shortcuts and cmd.exe often fail on it.
const work = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'zkplayer-package-'))), 'Été & amis (1) Łódź 日本')
mkdirSync(work)

/** The environment of a computer without Node. PowerShell 7 also leaks its modules, which Windows PowerShell cannot load. */
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(path|psmodulepath|port|node_.*|npm_.*)$/i.test(key)))
env.PATH = `${SYSTEM32};${process.env.SystemRoot}`

const children = new Set()
after(async () => {
  for (const child of children) if (child.exitCode === null) spawnSync(join(SYSTEM32, 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'])
  await delay(500)
  rmSync(join(work, '..'), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
})

// Relative names only: tar.exe fails on paths outside the ANSI code page.
const tar = (cwd, ...args) => execFileSync(join(SYSTEM32, 'tar.exe'), args, { cwd })
copyFileSync(ARCHIVE, join(work, 'archive.zip'))
tar(work, '-xf', 'archive.zip')
rmSync(join(work, 'archive.zip'))
const EXTRACTED = join(work, 'ZkPlayer')

const api = (port, path, options = {}) => fetch(`http://127.0.0.1:${port}/api/${path}`, { headers: { 'X-ZkPlayer': '1' }, signal: AbortSignal.timeout(2_000), ...options })

async function waitForHealth(port) {
  for (const deadline = Date.now() + 20_000; Date.now() < deadline; await delay(25)) {
    try {
      return await (await api(port, 'health')).json()
    } catch {
      // Not listening yet.
    }
  }
  throw new Error(`No answer on port ${port}`)
}

/** Runs a .cmd file without any window. */
function launch(file, args, port) {
  const child = spawn(join(SYSTEM32, 'cmd.exe'), ['/d', '/s', '/c', `""${file}" ${args}"`], {
    env: { ...env, PORT: String(port) }, windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.add(child)
  const result = { child, output: '', done: once(child, 'close').then(([code]) => code) }
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { result.output += text })
  return result
}

/** Runs PowerShell without blocking: some tests serve the files it downloads. */
async function powershell(script, extraEnv = {}) {
  const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${script}`], {
    env: { ...env, ...extraEnv }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  })
  children.add(child)
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text })
  const [code] = await once(child, 'close')
  return { code, output }
}

const quote = (value) => (typeof value === 'number' ? value : `'${String(value).replaceAll("'", "''")}'`)
const parameters = (values) => Object.entries(values).map(([name, value]) => (value === true ? `-${name}` : `-${name} ${quote(value)}`)).join(' ')

/** One pretended computer: every location the scripts can write to is in here. */
async function createPlace(name) {
  const dir = join(work, name)
  const place = { dir, install: join(dir, 'Programs', 'ZkPlayer'), desktop: join(dir, 'Bureau'), startMenu: join(dir, 'Menu'), port: await choosePort() }
  mkdirSync(place.desktop, { recursive: true })
  mkdirSync(place.startMenu)
  const common = { InstallDir: place.install, DesktopDir: place.desktop, StartMenuDir: place.startMenu, UninstallKey: '', Port: place.port, Quiet: true }
  place.parameters = (extra) => parameters({ ...common, ...extra })
  place.runInstall = (extra = { Archive: ARCHIVE }, extraEnv = {}) => powershell(`& ${quote(INSTALL)} ${place.parameters(extra)}; exit $LASTEXITCODE`, extraEnv)
  place.runUninstall = (script = join(place.install, 'app', 'uninstall.ps1'), extra = {}) => powershell(`& ${quote(script)} ${place.parameters(extra)}; exit $LASTEXITCODE`)
  place.siblings = () => readdirSync(join(dir, 'Programs'))
  return place
}

const listFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1).replaceAll('\\', '/'))
  .sort()

const readShortcut = async (folder) => JSON.parse((await powershell(`
  $link = (New-Object -ComObject Shell.Application).NameSpace(${quote(folder)}).ParseName('ZkPlayer.lnk').GetLink
  $icon = ''; [void]$link.GetIconLocation([ref]$icon)
  ConvertTo-Json @{ target = $link.Path; arguments = $link.Arguments; folder = $link.WorkingDirectory; window = $link.ShowCommand; icon = $icon }`)).output)

test('the archive holds the application, the official Node and nothing else', () => {
  const files = listFiles(EXTRACTED)
  const expectedServer = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'server'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n')
    .filter((file) => file.endsWith('.mjs') && !file.startsWith('server/testing/'))
  assert.deepEqual(files.filter((file) => !file.startsWith('app/dist/')), [
    'LICENSE', 'LISEZ-MOI.txt', 'ZkPlayer.cmd', 'app/install.ps1', 'app/uninstall.ps1', 'app/version.json', 'app/zkplayer.ico',
    'runtime/LICENSE-node.txt', 'runtime/node.exe', ...expectedServer.map((file) => `app/${file}`),
  ].sort())
  assert.ok(files.includes('app/dist/index.html'))
  assert.deepEqual(JSON.parse(readFileSync(join(EXTRACTED, 'app/version.json'), 'utf8')), { version })
  assert.deepEqual(readdirSync(work), ['ZkPlayer'])

  const sum = createHash('sha256').update(readFileSync(ARCHIVE)).digest('hex')
  assert.equal(readFileSync(join(ARCHIVE, '..', 'SHA256SUMS'), 'utf8'), `${sum}  ${ARCHIVE_NAME}\n`)
})

test('node.exe keeps the valid signature of the OpenJS Foundation', async () => {
  const { output } = await powershell(`$s = Get-AuthenticodeSignature -LiteralPath ${quote(join(EXTRACTED, 'runtime', 'node.exe'))}; "$($s.Status) $($s.SignerCertificate.Subject)"`)
  assert.match(output, /^Valid .*O=OpenJS Foundation/)
})

test('the scripts only hold ASCII characters', () => {
  // PowerShell 5.1 reads a file without byte order mark as ANSI, and `irm | iex` fails on one with it.
  for (const file of [INSTALL, SHORT_INSTALL, UNINSTALL]) assert.doesNotMatch(readFileSync(file, 'latin1'), /[^\x00-\x7f]/, file)
})

test('the launcher starts the server without Node in PATH, and closes when ZkPlayer quits', async (t) => {
  const port = await choosePort()
  const start = Date.now()
  const app = launch(join(EXTRACTED, 'ZkPlayer.cmd'), '--visible --no-open', port)
  assert.deepEqual(await waitForHealth(port), { ok: true, app: 'zkplayer', version })
  t.diagnostic(`first start: ${Date.now() - start} ms`)
  const page = await fetch(`http://127.0.0.1:${port}/`)
  assert.match(await page.text(), /<div id="app">/)
  await api(port, 'quit', { method: 'POST' })
  assert.equal(await app.done, 0)
  assert.doesNotMatch(app.output, /Erreur|introuvable/)
})

test('the launcher reopens itself with the message in sight when the port is taken', async () => {
  // The real windows, replaced by the console of the test. The rest of the file is unchanged.
  const dir = join(work, 'sans fenêtre')
  mkdirSync(dir)
  cpSync(EXTRACTED, dir, { recursive: true })
  const script = readFileSync(join(EXTRACTED, 'ZkPlayer.cmd'), 'utf8')
  const quiet = script.replaceAll('start "ZkPlayer" /min', 'start "ZkPlayer" /b').replaceAll('start "ZkPlayer" /d', 'start "ZkPlayer" /b /d')
  assert.equal(quiet.match(/^start .*$/gm).length, 2)
  assert.ok(quiet.match(/^start .*$/gm).every((line) => line.includes('/b')))
  writeFileSync(join(dir, 'ZkPlayer.cmd'), quiet)

  const other = createServer((_, res) => res.end('something else')).listen(0, '127.0.0.1')
  await once(other, 'listening')
  const app = launch(join(dir, 'ZkPlayer.cmd'), '--no-open', other.address().port)
  await app.done
  other.close()
  assert.equal(app.output.match(/déjà utilisé par un autre programme/g)?.length, 2, app.output)
  // Printed by `pause`, in the language of Windows.
  assert.match(app.output.trimEnd().split('\n').at(-1), /\. \. \.|…|\.\.\./)
})

test('the launcher explains what to do when it was not extracted with the rest', async () => {
  const dir = join(work, 'aperçu')
  mkdirSync(dir)
  copyFileSync(join(EXTRACTED, 'ZkPlayer.cmd'), join(dir, 'ZkPlayer.cmd'))
  const app = launch(join(dir, 'ZkPlayer.cmd'), '', await choosePort())
  assert.equal(await app.done, 1)
  assert.match(app.output, /Extraire tout/)
  assert.match(app.output, /archive/)
})

test('install.ps1 installs, updates a running ZkPlayer, and uninstall.ps1 removes only that', async () => {
  const place = await createPlace('installation')
  const first = await place.runInstall()
  assert.equal(first.code, 0, first.output)
  assert.match(first.output, new RegExp(`ZkPlayer ${version.replaceAll('.', '\\.')} est installé`))
  assert.deepEqual(listFiles(place.install), listFiles(EXTRACTED))
  assert.deepEqual(place.siblings(), ['ZkPlayer'])

  for (const folder of [place.desktop, place.startMenu]) {
    assert.deepEqual(await readShortcut(folder), {
      target: join(place.install, 'ZkPlayer.cmd'), arguments: '--window', folder: process.env.USERPROFILE, window: 7,
      icon: join(place.install, 'app', 'zkplayer.ico'),
    })
  }

  // An update, while the application runs, with a file of the user and an old file in the folder.
  writeFileSync(join(place.install, 'notes.txt'), 'mine')
  writeFileSync(join(place.install, 'app', 'dist', 'old.js'), 'old')
  const app = launch(join(place.install, 'ZkPlayer.cmd'), '--visible --no-open', place.port)
  await waitForHealth(place.port)
  const update = await place.runInstall()
  assert.equal(update.code, 0, update.output)
  assert.equal(await app.done, 0)
  assert.deepEqual(listFiles(place.install), [...listFiles(EXTRACTED), 'notes.txt'].sort())
  assert.deepEqual(place.siblings(), ['ZkPlayer'])

  writeFileSync(join(place.desktop, 'Autre.lnk'), 'mine')
  const removal = await place.runUninstall()
  assert.equal(removal.code, 0, removal.output)
  assert.deepEqual(listFiles(place.install), ['notes.txt'])
  assert.deepEqual(readdirSync(place.desktop), ['Autre.lnk'])
  assert.deepEqual(readdirSync(place.startMenu), [])
})

test('uninstall.ps1 stops ZkPlayer and removes the empty folder', async () => {
  const place = await createPlace('désinstallation')
  assert.equal((await place.runInstall()).code, 0)
  const app = launch(join(place.install, 'ZkPlayer.cmd'), '--visible --no-open', place.port)
  await waitForHealth(place.port)
  const { code, output } = await place.runUninstall()
  assert.equal(code, 0, output)
  assert.equal(await app.done, 0)
  assert.deepEqual(place.siblings(), [])
})

test('uninstall.ps1 finds its own folder when Windows runs it', async () => {
  const place = await createPlace('application installée')
  assert.equal((await place.runInstall()).code, 0)
  // As in the command that install.ps1 declares: -File, and no -InstallDir.
  const script = join(place.install, 'app', 'uninstall.ps1')
  const child = spawn(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Quiet',
    '-DesktopDir', place.desktop, '-StartMenuDir', place.startMenu, '-UninstallKey', '', '-Port', String(place.port)], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  children.add(child)
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (text) => { output += text })
  assert.deepEqual(await once(child, 'close'), [0, null], output)
  assert.deepEqual(place.siblings(), [])
  assert.deepEqual(readdirSync(place.desktop), [])
})

test('install.ps1 refuses an altered archive and keeps the installed version', async () => {
  const place = await createPlace('archive modifiée')
  assert.equal((await place.runInstall()).code, 0)
  writeFileSync(join(place.install, 'app', 'marker.txt'), 'installed first')
  const dir = join(place.dir, 'téléchargement')
  mkdirSync(dir)
  const bytes = readFileSync(ARCHIVE)
  bytes[bytes.length >> 1] ^= 1
  writeFileSync(join(dir, ARCHIVE_NAME), bytes)
  copyFileSync(join(ARCHIVE, '..', 'SHA256SUMS'), join(dir, 'SHA256SUMS'))

  const altered = await place.runInstall({ Archive: join(dir, ARCHIVE_NAME) })
  assert.equal(altered.code, 1)
  assert.match(altered.output, /empreinte/i)
  writeFileSync(join(dir, 'SHA256SUMS'), 'nothing useful\n')
  const unlisted = await place.runInstall({ Archive: join(dir, ARCHIVE_NAME) })
  assert.equal(unlisted.code, 1)
  assert.match(unlisted.output, /SHA256SUMS/)
  assert.ok(existsSync(join(place.install, 'app', 'marker.txt')))
  assert.deepEqual(place.siblings(), ['ZkPlayer'])
})

test('install.ps1 works in a Windows PowerShell that finds the modules of PowerShell 7 first', async () => {
  // What a terminal opened by a program started from PowerShell 7 inherits.
  const module = join(work, 'modules', 'Microsoft.PowerShell.Security')
  mkdirSync(module, { recursive: true })
  writeFileSync(join(module, 'Microsoft.PowerShell.Security.psd1'), "@{ ModuleVersion = '7.0.0.0'; PowerShellVersion = '7.0'; CompatiblePSEditions = 'Core'; CmdletsToExport = 'Get-AuthenticodeSignature' }")
  const place = await createPlace('modules-7')
  const { code, output } = await place.runInstall(undefined, { PSModulePath: join(work, 'modules') })
  assert.equal(code, 0, output)
  assert.deepEqual(listFiles(place.install), listFiles(EXTRACTED))
})

test('install.ps1 refuses a node.exe that is not signed, even with a matching checksum', async () => {
  const place = await createPlace('signature')
  const dir = join(place.dir, 'paquet')
  cpSync(EXTRACTED, join(dir, 'ZkPlayer'), { recursive: true })
  const node = readFileSync(join(dir, 'ZkPlayer', 'runtime', 'node.exe'))
  node[node.length >> 1] ^= 1
  writeFileSync(join(dir, 'ZkPlayer', 'runtime', 'node.exe'), node)
  const archive = join(place.dir, ARCHIVE_NAME)
  tar(dir, '-a', '-cf', `../${ARCHIVE_NAME}`, 'ZkPlayer')
  writeFileSync(join(place.dir, 'SHA256SUMS'), `${createHash('sha256').update(readFileSync(archive)).digest('hex')}  ${ARCHIVE_NAME}\n`)
  const { code, output } = await place.runInstall({ Archive: archive })
  assert.equal(code, 1)
  assert.match(output, /signature/i)
  assert.deepEqual(place.siblings(), [])
})

test('install.ps1 restores the previous version when a file cannot be replaced', async () => {
  const place = await createPlace('retour arrière')
  assert.equal((await place.runInstall()).code, 0)
  const marker = join(place.install, 'app', 'marker.txt')
  writeFileSync(marker, 'installed first')
  const before = listFiles(place.install)
  const handle = openSync(marker)
  try {
    const { code, output } = await place.runInstall()
    assert.equal(code, 1)
    assert.match(output, /version précédente/)
    assert.deepEqual(listFiles(place.install), before)
    assert.deepEqual(place.siblings(), ['ZkPlayer'])
  } finally {
    closeSync(handle)
  }
})

test('uninstall.ps1 loses nothing when a file is in use, and can run again', async () => {
  const place = await createPlace('fichier utilisé')
  assert.equal((await place.runInstall()).code, 0)
  const handle = openSync(join(place.install, 'app', 'dist', 'index.html'))
  try {
    assert.equal((await place.runUninstall()).code, 1)
    assert.ok(existsSync(join(place.install, 'app', 'uninstall.ps1')))
  } finally {
    closeSync(handle)
  }
  const { code, output } = await place.runUninstall()
  assert.equal(code, 0, output)
  assert.deepEqual(place.siblings(), [])
})

/** Closes the window of the installation while it waits for a file held by another program. */
async function interruptUpdate(place) {
  const marker = join(place.install, 'app', 'marker.txt')
  writeFileSync(marker, 'installed first')
  const handle = openSync(marker)
  const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `& ${quote(INSTALL)} ${place.parameters({ Archive: ARCHIVE })}`], { env, windowsHide: true, stdio: 'ignore' })
  children.add(child)
  const backup = () => place.siblings().find((name) => name.endsWith('.old'))
  for (const deadline = Date.now() + 60_000; !backup() || !existsSync(join(place.dir, 'Programs', backup(), 'runtime')); await delay(20)) {
    assert.ok(Date.now() < deadline && child.exitCode === null, 'the update did not reach the locked file')
  }
  await delay(300)
  child.kill()
  await once(child, 'exit')
  closeSync(handle)
}

test('an update stopped halfway leaves a ZkPlayer that can be removed or updated', async () => {
  const place = await createPlace('mise à jour interrompue')
  for (const next of ['runInstall', 'runUninstall']) {
    assert.equal((await place.runInstall()).code, 0)
    await interruptUpdate(place)
    assert.ok(place.siblings().length > 1)
    const files = listFiles(place.install)
    for (const file of ['ZkPlayer.cmd', 'app/uninstall.ps1', 'app/version.json']) assert.ok(files.includes(file), file)
    const { code, output } = await place[next]()
    assert.equal(code, 0, output)
    assert.deepEqual(place.siblings(), next === 'runInstall' ? ['ZkPlayer'] : [])
  }
})

test('both scripts repair an installation stopped between two moves', async () => {
  const place = await createPlace('installation interrompue')
  const programs = join(place.dir, 'Programs')
  // [entries moved away, whether the folder also holds a file of the user]
  const states = [[['ZkPlayer.cmd'], true], [['app'], true], [['ZkPlayer.cmd', 'LISEZ-MOI.txt', 'LICENSE', 'runtime'], false]]
  for (const [moved, notes] of states) {
    for (const uninstall of [false, true]) {
      assert.equal((await place.runInstall()).code, 0)
      const backup = join(programs, 'ZkPlayer.0123abcd.old')
      mkdirSync(backup)
      mkdirSync(join(programs, 'ZkPlayer.0123abcd.new', 'ZkPlayer'), { recursive: true })
      for (const name of moved) renameSync(join(place.install, name), join(backup, name))
      if (notes) writeFileSync(join(place.install, 'notes.txt'), 'mine')

      const { code, output } = await (uninstall ? place.runUninstall(UNINSTALL) : place.runInstall())
      assert.equal(code, 0, `${moved} ${output}`)
      const kept = notes ? ['notes.txt'] : []
      if (uninstall && !notes) assert.deepEqual(place.siblings(), [])
      else {
        assert.deepEqual(place.siblings(), ['ZkPlayer'])
        assert.deepEqual(listFiles(place.install), [...(uninstall ? [] : listFiles(EXTRACTED)), ...kept].sort())
      }
      rmSync(place.install, { recursive: true, force: true })
    }
  }

  // A first installation has no previous version: only a part of the new one is there.
  cpSync(join(EXTRACTED, 'runtime'), join(place.install, 'runtime'), { recursive: true })
  const { code, output } = await place.runInstall()
  assert.equal(code, 0, output)
  assert.deepEqual(listFiles(place.install), listFiles(EXTRACTED))
})

test('what an interrupted installation left never makes a foreign folder ours', async () => {
  const place = await createPlace('dossier étranger')
  const backup = join(place.dir, 'Programs', 'ZkPlayer.0123abcd.old')
  cpSync(EXTRACTED, backup, { recursive: true })
  for (const foreign of ['app/important.txt', 'runtime/important.txt', 'important.txt', 'LICENSE']) {
    const file = join(place.install, foreign)
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, 'mine')
    for (const run of [() => place.runInstall(), () => place.runUninstall(UNINSTALL)]) {
      const { code, output } = await run()
      assert.equal(code, 1, `${foreign} ${output}`)
      assert.deepEqual(listFiles(place.install), [foreign])
      assert.deepEqual(listFiles(backup), listFiles(EXTRACTED))
    }
    rmSync(place.install, { recursive: true })
  }
})

test('the functions the two scripts share are the same', () => {
  const read = (file, name) => {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    const start = lines.findIndex((line) => line.trimStart().startsWith(`function ${name}(`))
    assert.ok(start >= 0, `${file} ${name}`)
    const indent = lines[start].search(/\S/)
    const end = lines.findIndex((line, i) => i > start && line === `${' '.repeat(indent)}}`)
    return lines.slice(start, end + 1).map((line) => line.slice(indent))
  }
  for (const name of ['Test-Entry', 'Test-ZkPlayerFolder', 'Get-Leftovers', 'Restore-ZkPlayerFolder', 'Invoke-WithRetry', 'Move-Entry']) {
    assert.deepEqual(read(INSTALL, name), read(UNINSTALL, name), name)
  }
})

test('neither script touches a folder that is not the one of ZkPlayer', async () => {
  const place = await createPlace('autre dossier')
  mkdirSync(join(place.install, 'app'), { recursive: true })
  writeFileSync(join(place.install, 'app', 'important.txt'), 'mine')
  const install = await place.runInstall()
  assert.equal(install.code, 1)
  assert.match(install.output, /autre chose/)
  const uninstall = await place.runUninstall(UNINSTALL)
  assert.equal(uninstall.code, 1)
  assert.match(uninstall.output, /n'est pas/)
  assert.deepEqual(listFiles(place.install), ['app/important.txt'])
})

test('shortcuts to another program are neither replaced nor removed', async () => {
  const place = await createPlace('autre raccourci')
  const other = join(place.dir, 'autre.cmd')
  writeFileSync(other, '')
  const create = await powershell(`
    [IO.File]::WriteAllBytes(${quote(join(place.desktop, 'ZkPlayer.lnk'))}, (New-Object byte[] 0))
    $link = (New-Object -ComObject Shell.Application).NameSpace(${quote(place.desktop)}).ParseName('ZkPlayer.lnk').GetLink
    $link.Path = ${quote(other)}; $link.Save()`)
  assert.equal(create.code, 0, create.output)
  const install = await place.runInstall()
  assert.equal(install.code, 0, install.output)
  assert.match(install.output, /raccourci/)
  assert.equal((await readShortcut(place.desktop)).target, other)
  assert.equal((await place.runUninstall()).code, 0)
  assert.deepEqual(readdirSync(place.desktop), ['ZkPlayer.lnk'])
  assert.deepEqual(readdirSync(place.startMenu), [])
})

test('install.ps1 downloads the latest release when it runs from memory', async (t) => {
  const place = await createPlace('mémoire')
  const files = {
    '/install.ps1': readFileSync(INSTALL),
    '/releases/latest/download/SHA256SUMS': Buffer.from(`${'0'.repeat(64)}  ZkPlayer.Desktop_${version}_x64-setup.exe\n${readFileSync(join(ARCHIVE, '..', 'SHA256SUMS'), 'utf8')}`),
    [`/releases/download/v${version}/${ARCHIVE_NAME}`]: readFileSync(ARCHIVE),
  }
  const requests = []
  const server = createServer((req, res) => {
    requests.push(req.url)
    const body = files[req.url]
    // Same types as GitHub.
    res.writeHead(body ? 200 : 404, { 'Content-Type': req.url.endsWith('.ps1') ? 'text/plain; charset=utf-8' : 'application/octet-stream' }).end(body)
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = `http://127.0.0.1:${server.address().port}`

  // `irm | iex` cannot take parameters, and the default ones point to the real Desktop.
  const { output } = await powershell(`
    Invoke-Expression ('function Install-FromMemory {' + (Invoke-RestMethod ${quote(`${url}/install.ps1`)}) + '}')
    Install-FromMemory ${place.parameters({ ReleasesUrl: `${url}/releases` })}
    'the session goes on'`)
  assert.match(output, /est installé[^]*the session goes on/)
  assert.deepEqual(requests, Object.keys(files))
  assert.deepEqual(listFiles(place.install), listFiles(EXTRACTED))

  // As long as the latest release has no web version, and without network.
  delete files['/releases/latest/download/SHA256SUMS']
  const missing = await place.runInstall({ ReleasesUrl: `${url}/releases` })
  assert.equal(missing.code, 1)
  assert.match(missing.output, /Internet|GitHub/)
})

test('the short address runs the real installer', () => {
  const [, path] = /^Invoke-RestMethod https:\/\/raw\.githubusercontent\.com\/Zyksa\/ZkIptvPlayer\/main\/(\S+) \| Invoke-Expression$/m.exec(readFileSync(SHORT_INSTALL, 'utf8'))
  assert.equal(join(ROOT, path), INSTALL)
  assert.match(readFileSync(join(ROOT, 'README.md'), 'utf8'), /irm https:\/\/github\.com\/Zyksa\/ZkIptvPlayer\/raw\/main\/install\.ps1 \| iex/)
})

test('install.ps1 installs VLC when it is missing, and says so when it cannot', async () => {
  // Only the functions of the script, with a pretended winget.
  const run = async (winget, start) => (await powershell(`
    $ast = [Management.Automation.Language.Parser]::ParseFile(${quote(INSTALL)}, [ref]$null, [ref]$null)
    . ([scriptblock]::Create((($ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] }, $true) | ForEach-Object { $_.Extent.Text }) -join [Environment]::NewLine)))
    $ErrorActionPreference = 'Stop'
    $script:hasVlc = $false
    function Test-Vlc { $script:hasVlc }
    function Get-Command { ${winget} }
    function Start-Process { param($FilePath, $ArgumentList, [switch]$NoNewWindow, [switch]$Wait) "started: $FilePath $ArgumentList"; ${start} }
    Install-Vlc
    'the installation goes on'`)).output
  const found = "[pscustomobject]@{ Source = 'winget.exe' }"

  const installed = await run(found, '$script:hasVlc = $true')
  assert.match(installed, /started: winget\.exe install --id VideoLAN\.VLC --exact --source winget/)
  assert.doesNotMatch(installed, /VLC manque encore/)
  for (const output of [await run('', ''), await run(found, ''), await run(found, "throw 'refused'")]) {
    assert.match(output, /VLC manque encore[^]*https:\/\/www\.videolan\.org\/vlc\/[^]*the installation goes on/)
  }
})

test('install.ps1 and uninstall.ps1 declare and remove the application in Windows', async () => {
  const place = await createPlace('registre')
  // Only the functions of the script, with a registry that is a variable.
  const { code, output } = await powershell(`
    function Import-Functions($Path) {
      $ast = [Management.Automation.Language.Parser]::ParseFile($Path, [ref]$null, [ref]$null)
      ($ast.FindAll({ $args[0] -is [Management.Automation.Language.FunctionDefinitionAst] }, $true) | ForEach-Object { $_.Extent.Text }) -join [Environment]::NewLine
    }
    $script:key = @{}
    function New-Item { $script:key['(created)'] = "$args" }
    function New-ItemProperty { param($Path, $Name, $Value, $PropertyType, [switch]$Force) $script:key[$Name] = $Value }
    . ([scriptblock]::Create((Import-Functions ${quote(INSTALL)})))
    Register-Uninstaller -Key 'HKCU:\\fake' -InstallDir ${quote(EXTRACTED)} -Version '1.2.3'
    function Test-Path { $true }
    function Get-ItemProperty { [pscustomobject]@{ InstallLocation = $script:location } }
    function Remove-Item { $script:removed = "$args" }
    . ([scriptblock]::Create((Import-Functions ${quote(UNINSTALL)})))
    $script:location = 'C:\\elsewhere'
    Unregister-Uninstaller -Key 'HKCU:\\fake' -InstallDir ${quote(EXTRACTED)}
    $script:key['(removed for another folder)'] = [string]$script:removed
    $script:location = ${quote(EXTRACTED)}
    Unregister-Uninstaller -Key 'HKCU:\\fake' -InstallDir ${quote(EXTRACTED)}
    $script:key['(removed)'] = [string]$script:removed
    ConvertTo-Json $script:key`)
  assert.equal(code, 0, output)
  const key = JSON.parse(output)
  assert.match(key['(created)'], /HKCU:\\fake/)
  assert.equal(key.DisplayName, 'ZkPlayer')
  assert.equal(key.DisplayVersion, '1.2.3')
  assert.equal(key.InstallLocation, EXTRACTED)
  assert.ok(key.UninstallString.includes(`-File "${join(EXTRACTED, 'app', 'uninstall.ps1')}"`))
  assert.match(key.QuietUninstallString, / -Quiet$/)
  assert.ok(key.EstimatedSize > 50_000)
  assert.equal(key['(removed for another folder)'], '')
  assert.match(key['(removed)'], /HKCU:\\fake/)
})

// Not `CI`, which a tool can set on a personal computer: these tests open windows
// and use the real Desktop, Start menu and registry.
const onRunner = { skip: process.env.GITHUB_ACTIONS !== 'true' && 'only on a GitHub runner', timeout: 120_000 }

test('a double-click opens a reduced window', onRunner, async () => {
  const port = await choosePort()
  const first = launch(join(EXTRACTED, 'ZkPlayer.cmd'), '--no-open', port)
  assert.deepEqual(await once(first.child, 'exit'), [0, null])
  await waitForHealth(port)
  await api(port, 'quit', { method: 'POST' })
  // The new window holds the output of the first one: it ends when this window closes.
  await first.done
})

/** ZkPlayer 1.0.0, open, which finds the version of the archive on a server of the test. */
async function openOldVersion(t, name) {
  const place = await createPlace(name)
  assert.equal((await place.runInstall()).code, 0)
  const files = {
    '/latest': JSON.stringify({ tag_name: `v${version}`, html_url: 'https://github.com/Zyksa/ZkIptvPlayer/releases' }),
    [`/download/v${version}/SHA256SUMS`]: readFileSync(join(ARCHIVE, '..', 'SHA256SUMS')),
    [`/download/v${version}/${ARCHIVE_NAME}`]: readFileSync(ARCHIVE),
  }
  const github = createServer((req, res) => res.writeHead(files[req.url] ? 200 : 404).end(files[req.url])).listen(0, '127.0.0.1')
  await once(github, 'listening')
  t.after(() => github.close())
  const url = `http://127.0.0.1:${github.address().port}`
  // The rest of these files is unchanged.
  for (const [file, address, local] of [
    ['info.mjs', 'https://api.github.com/repos/Zyksa/ZkIptvPlayer/releases/latest', `${url}/latest`],
    ['update.mjs', 'https://github.com/Zyksa/ZkIptvPlayer/releases', url],
  ]) {
    const path = join(place.install, 'app', 'server', file)
    const script = readFileSync(path, 'utf8')
    assert.equal(script.split(`'${address}'`).length, 2, file)
    writeFileSync(path, script.replace(address, local))
  }
  writeFileSync(join(place.install, 'app', 'version.json'), '{"version":"1.0.0"}')
  // The user does not want this one.
  rmSync(join(place.desktop, 'ZkPlayer.lnk'))
  const { child } = launch(join(place.install, 'ZkPlayer.cmd'), '--visible --no-open', place.port)
  // Not the end of its output, which the ZkPlayer that takes over holds.
  const stopped = once(child, 'exit')
  assert.equal((await waitForHealth(place.port)).version, '1.0.0')
  return { place, stopped }
}
const updateFolders = () => readdirSync(tmpdir()).filter((name) => /^ZkPlayer-/.test(name)).sort()

test('ZkPlayer replaces itself with the latest version, then opens again', onRunner, async (t) => {
  const before = updateFolders()
  const { place, stopped } = await openOldVersion(t, 'mise à jour automatique')
  assert.equal((await (await api(place.port, 'info')).json()).canUpdate, true)
  assert.equal((await api(place.port, 'update', { method: 'POST' })).status, 202)
  assert.deepEqual(await stopped, [0, null])
  assert.equal((await waitForHealth(place.port)).version, version)
  // The cleaning ends after the new version has started.
  for (const deadline = Date.now() + 20_000; Date.now() < deadline && place.siblings().length > 1; await delay(100));
  assert.deepEqual(place.siblings(), ['ZkPlayer'])
  assert.deepEqual(updateFolders(), before)
  assert.deepEqual(listFiles(place.install), listFiles(EXTRACTED))
  assert.deepEqual(readdirSync(place.desktop), [])
  await api(place.port, 'quit', { method: 'POST' })
})

test('the previous version opens again when the update fails', onRunner, async (t) => {
  const { place, stopped } = await openOldVersion(t, 'mise à jour ratée')
  const handle = openSync(join(place.install, 'app', 'dist', 'index.html'))
  try {
    await api(place.port, 'update', { method: 'POST' })
    assert.deepEqual(await stopped, [0, null])
    await delay(1_000)
    assert.equal((await waitForHealth(place.port)).version, '1.0.0')
    assert.deepEqual(await (await api(place.port, 'update')).json(), { version: '1.0.0', phase: 'idle', progress: null })
  } finally {
    closeSync(handle)
  }
  await api(place.port, 'quit', { method: 'POST' })
})

test('Windows opens and removes the application installed in the default locations', onRunner, async () => {
  const install = await powershell(`& ${quote(INSTALL)} -Archive ${quote(ARCHIVE)} -Quiet; exit $LASTEXITCODE`)
  assert.equal(install.code, 0, install.output)
  assert.doesNotMatch(install.output, /raccourci n'a pas|n'a pas pu/)
  const opened = await powershell("Start-Process -FilePath (Join-Path ([Environment]::GetFolderPath('Programs')) 'ZkPlayer.lnk')")
  assert.equal(opened.code, 0, opened.output)
  await waitForHealth(14300)

  const readKey = "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ZkPlayer' -ErrorAction SilentlyContinue"
  const command = (await powershell(`(${readKey}).QuietUninstallString`)).output.trim()
  assert.match(command, /uninstall\.ps1/)
  const removal = spawnSync(join(SYSTEM32, 'cmd.exe'), ['/d', '/s', '/c', `"${command}"`], { env, windowsVerbatimArguments: true, encoding: 'utf8' })
  assert.equal(removal.status, 0, removal.stdout + removal.stderr)
  const { output } = await powershell(`"[$(${readKey})]"; foreach ($folder in 'Desktop', 'Programs') { Test-Path (Join-Path ([Environment]::GetFolderPath($folder)) 'ZkPlayer.lnk') }`)
  assert.deepEqual(output.trim().split(/\r?\n/), ['[]', 'False', 'False'])
  assert.ok(!existsSync(join(process.env.LOCALAPPDATA, 'Programs', 'ZkPlayer')))
})
