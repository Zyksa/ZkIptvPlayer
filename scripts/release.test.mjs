// Tests of the release scripts: npm run test:scripts
// Every Git command runs in a temporary repository, never in this one.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const work = mkdtempSync(join(tmpdir(), 'zkplayer-scripts-'))
after(() => rmSync(work, { recursive: true, force: true }))

const runScript = (name, args, options = {}) => {
  const result = spawnSync(process.execPath, [join(ROOT, 'scripts', name), ...args], { encoding: 'utf8', ...options })
  return { code: result.status, output: result.stdout + result.stderr }
}

// --- bump-version.mjs ---

const VERSION_FILES = ['package.json', 'package-lock.json', 'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock']

/** A repository with the real version files, and a bare remote that must never receive anything. */
function createRepository(name) {
  const dir = join(work, name)
  const remote = `${dir}-remote`
  mkdirSync(join(dir, 'src-tauri'), { recursive: true })
  for (const file of VERSION_FILES) writeFileSync(join(dir, file), readFileSync(join(ROOT, file)))
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [99.0.1]\n\n- Test.\n\n## [99.1.0]\n\n- Test.\n')
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  execFileSync('git', ['init', '--quiet', '--bare', remote])
  git('init', '--quiet', '--initial-branch=main')
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) {
    git('config', key, value)
  }
  git('remote', 'add', 'origin', remote)
  const bump = (...args) => runScript('bump-version.mjs', args, { cwd: dir })
  const versions = () => VERSION_FILES.map((file) => {
    const text = readFileSync(join(dir, file), 'utf8')
    if (file.endsWith('.json')) return JSON.parse(text).version
    return /name = "zkplayer-desktop"\r?\nversion = "([^"]+)"/.exec(text)?.[1]
  })
  for (const file of VERSION_FILES) {
    const path = join(dir, file)
    const current = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(`"${current}"`, '"99.0.0"'))
  }
  git('add', '.')
  git('commit', '--quiet', '-m', 'start')
  return { dir, remote, git, bump, versions }
}

test('bump-version writes the same version in the five files, commits and tags locally', () => {
  const { git, bump, versions, remote } = createRepository('patch')
  const { code, output } = bump('patch')
  assert.equal(code, 0, output)
  assert.deepEqual(versions(), Array(5).fill('99.0.1'))
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(git('rev-parse', 'v99.0.1'), git('rev-parse', 'HEAD'))
  assert.match(output, /git push origin main/)
  assert.match(output, /git push origin v99\.0\.1/)
  assert.equal(execFileSync('git', ['--git-dir', remote, 'for-each-ref'], { encoding: 'utf8' }), '')
})

test('bump-version accepts minor and an explicit number', () => {
  const minor = createRepository('minor')
  assert.equal(minor.bump('minor').code, 0)
  assert.deepEqual(minor.versions(), Array(5).fill('99.1.0'))
  const explicit = createRepository('explicit')
  assert.equal(explicit.bump('99.1.0').code, 0)
  assert.deepEqual(explicit.versions(), Array(5).fill('99.1.0'))
})

test('bump-version commits the changelog written for the release', () => {
  const { dir, git, bump } = createRepository('changelog')
  writeFileSync(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## [100.0.0]\n\n- Written just before.\n')
  const { code, output } = bump('major')
  assert.equal(code, 0, output)
  assert.match(git('show', '--stat', 'HEAD'), /CHANGELOG\.md/)
})

test('bump-version changes nothing in a dry run', () => {
  const { git, bump, versions } = createRepository('dry')
  const head = git('rev-parse', 'HEAD')
  const { code, output } = bump('patch', '--dry-run')
  assert.equal(code, 0, output)
  assert.match(output, /99\.0\.1/)
  assert.deepEqual(versions(), Array(5).fill('99.0.0'))
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('tag'), '')
})

test('bump-version refuses, without changing anything', async (t) => {
  const cases = {
    'an existing tag': { args: ['patch'], prepare: ({ git }) => git('tag', 'v99.0.1'), expected: /v99\.0\.1/ },
    'other uncommitted changes': { args: ['patch'], prepare: ({ dir }) => writeFileSync(join(dir, 'other.txt'), 'x'), expected: /other\.txt/ },
    'a version missing from the changelog': { args: ['major'], expected: /CHANGELOG/ },
    'an older version': { args: ['98.0.0'], expected: /98\.0\.0/ },
    'an unreadable version': { args: ['99.1'], expected: /patch/ },
    'no argument': { args: [], expected: /patch/ },
  }
  for (const [name, { args, prepare, expected }] of Object.entries(cases)) {
    await t.test(name, () => {
      const repository = createRepository(name.replaceAll(' ', '-'))
      prepare?.(repository)
      const [head, tags] = [repository.git('rev-parse', 'HEAD'), repository.git('show-ref', '--heads', '--tags')]
      const { code, output } = repository.bump(...args)
      assert.equal(code, 1)
      assert.match(output, expected)
      assert.deepEqual(repository.versions(), Array(5).fill('99.0.0'))
      assert.equal(repository.git('rev-parse', 'HEAD'), head)
      assert.equal(repository.git('show-ref', '--heads', '--tags'), tags)
    })
  }
})

// --- sign-bundle.mjs and generate-latest-json.mjs ---

const { version, productName } = JSON.parse(readFileSync(join(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'))
const PASSWORD = 'a "password" with %PATH% & $HOME'

const asset = (suffix) => `${productName.replaceAll(' ', '.')}_${version}_${suffix}`
const BUNDLES = ['x64-setup.exe', 'amd64.AppImage', 'amd64.deb']

function createBundles(name) {
  const dir = join(work, name)
  for (const suffix of BUNDLES) {
    mkdirSync(join(dir, suffix), { recursive: true })
    writeFileSync(join(dir, suffix, `${productName}_${version}_${suffix}`), `fake ${suffix}`)
  }
  return dir
}

const signingEnv = (extra) => {
  const env = { ...process.env, ...extra }
  for (const [key, value] of Object.entries(extra)) if (value === undefined) delete env[key]
  return env
}

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
const generateKey = (name, password) => {
  const path = join(work, name)
  execFileSync(process.execPath, [cli, 'signer', 'generate', '--ci', '-p', password, '-w', path], { stdio: 'ignore' })
  return path
}
const keyPath = generateKey('test.key', PASSWORD)

test('sign-bundle signs each installer, and latest.json has one entry per format', () => {
  const bundles = createBundles('bundles')
  const out = join(work, 'signed')
  const signed = runScript('sign-bundle.mjs', [bundles, out], {
    env: signingEnv({ TAURI_SIGNING_PRIVATE_KEY: readFileSync(keyPath, 'utf8'), TAURI_SIGNING_PRIVATE_KEY_PASSWORD: PASSWORD }),
  })
  assert.equal(signed.code, 0, signed.output)
  assert.ok(!signed.output.includes(PASSWORD))
  assert.deepEqual(readdirSync(out).sort(), BUNDLES.flatMap((suffix) => [asset(suffix), `${asset(suffix)}.sig`]).sort())

  const changelog = join(work, 'CHANGELOG.md')
  writeFileSync(changelog, `## [${version}]\n\n- Notes.\n`)
  const generated = runScript('generate-latest-json.mjs', [out, changelog])
  assert.equal(generated.code, 0, generated.output)
  const latest = JSON.parse(readFileSync(join(out, 'latest.json'), 'utf8'))
  assert.equal(latest.version, `v${version}`)
  assert.equal(latest.notes, '- Notes.')
  assert.deepEqual(
    Object.fromEntries(Object.entries(latest.platforms).map(([key, { url }]) => [key, url.split('/').at(-1)])),
    {
      'windows-x86_64-nsis': asset('x64-setup.exe'),
      'windows-x86_64': asset('x64-setup.exe'),
      'linux-x86_64-appimage': asset('amd64.AppImage'),
      'linux-x86_64': asset('amd64.AppImage'),
      'linux-x86_64-deb': asset('amd64.deb'),
    },
  )
  assert.equal(latest.platforms['linux-x86_64-deb'].signature, readFileSync(join(out, `${asset('amd64.deb')}.sig`), 'utf8'))
})

test('sign-bundle signs with a key that has no password', async (t) => {
  const bundles = createBundles('no-password')
  const key = readFileSync(generateKey('no-password.key', ''), 'utf8')
  // GitHub gives an empty text for a secret that does not exist.
  for (const [name, password] of [['empty', ''], ['absent', undefined]]) {
    await t.test(`${name} variable`, () => {
      const out = join(work, `no-password-${name}`)
      const { code, output } = runScript('sign-bundle.mjs', [bundles, out], {
        env: signingEnv({ TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password }),
        timeout: 60_000,
      })
      assert.equal(code, 0, output)
      assert.match(output, /sans mot de passe/)
      assert.deepEqual(readdirSync(out).sort(), BUNDLES.flatMap((suffix) => [asset(suffix), `${asset(suffix)}.sig`]).sort())
    })
  }
})

test('sign-bundle refuses a forgotten password, a missing key and an empty folder', () => {
  const bundles = createBundles('refused')
  const key = readFileSync(keyPath, 'utf8')
  const out = join(work, 'refused-out')
  const forgotten = join(work, 'forgotten-out')
  const noPassword = runScript('sign-bundle.mjs', [bundles, forgotten], {
    env: signingEnv({ TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' }),
    timeout: 60_000,
  })
  assert.equal(noPassword.code, 1)
  assert.ok(!readdirSync(forgotten).some((name) => name.endsWith('.sig')))

  const noKey = runScript('sign-bundle.mjs', [bundles, out], { env: signingEnv({ TAURI_SIGNING_PRIVATE_KEY: undefined, TAURI_SIGNING_PRIVATE_KEY_PATH: undefined, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: PASSWORD }) })
  assert.equal(noKey.code, 1)
  assert.match(noKey.output, /TAURI_SIGNING_PRIVATE_KEY/)

  const empty = join(work, 'no-bundle')
  mkdirSync(empty)
  const nothing = runScript('sign-bundle.mjs', [empty, out], { env: signingEnv({ TAURI_SIGNING_PRIVATE_KEY: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: PASSWORD }) })
  assert.equal(nothing.code, 1)
  assert.match(nothing.output, /Aucun installeur/)
  assert.ok(!existsSync(out))
})

test('generate-latest-json refuses an incomplete set of installers', () => {
  const dir = join(work, 'incomplete')
  mkdirSync(dir)
  for (const suffix of BUNDLES.slice(0, 2)) for (const extension of ['', '.sig']) writeFileSync(join(dir, asset(suffix) + extension), 'x')
  const { code, output } = runScript('generate-latest-json.mjs', [dir], { cwd: ROOT })
  assert.equal(code, 1)
  assert.match(output, /amd64\.deb/)
  assert.ok(!existsSync(join(dir, 'latest.json')))
})

// --- release-notes.mjs and package-web.mjs ---

test('release-notes prints the section of one version', () => {
  const { code, output } = runScript('release-notes.mjs', ['1.1.1'], { cwd: ROOT })
  assert.equal(code, 0, output)
  assert.match(output, /^### Nouveautés/)
  assert.doesNotMatch(output, /## \[/)
  assert.equal(runScript('release-notes.mjs', ['0.0.1'], { cwd: ROOT }).code, 1)
})

test('package-web refuses a Node archive whose checksum differs, even from its cache', async () => {
  const { fetchVerified } = await import('./package-web.mjs')
  const file = join(work, 'cache', 'node.zip')
  const sha256 = '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' // "hello"
  const answer = (text) => async () => new Response(text)

  await assert.rejects(fetchVerified('https://example.invalid/', sha256, file, answer('altered')), /[Ee]mpreinte/)
  assert.ok(!existsSync(file))
  await fetchVerified('https://example.invalid/', sha256, file, answer('hello'))
  assert.equal(readFileSync(file, 'utf8'), 'hello')

  writeFileSync(file, 'altered later')
  await fetchVerified('https://example.invalid/', sha256, file, answer('hello'))
  assert.equal(readFileSync(file, 'utf8'), 'hello')
  await assert.rejects(fetchVerified('https://example.invalid/', sha256, join(work, 'none.zip'), async () => new Response('', { status: 404 })), /404/)
})

// --- start-web.bat ---

test('start-web.bat installs the dependencies again only when the lock file has changed', { skip: process.platform !== 'win32' }, () => {
  const dir = join(work, 'Été & amis (1)')
  const bin = join(work, 'npm factice')
  for (const folder of [dir, bin]) mkdirSync(folder)
  writeFileSync(join(dir, 'start-web.bat'), readFileSync(join(ROOT, 'start-web.bat')))
  // Stands in for npm: `ci` empties node_modules, like the real one, and fails on demand.
  writeFileSync(join(bin, 'npm.cmd'), [
    '@echo off', '>>npm.log echo %*', 'if not "%1"=="ci" exit /b 0',
    'if exist node_modules rmdir /s /q node_modules', 'mkdir node_modules',
    'if exist offline exit /b 1', '>node_modules\\.package-lock.json echo {}', '',
  ].join('\r\n'))
  const system = join(process.env.SystemRoot, 'System32')
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'path'))
  env.PATH = [bin, dirname(process.execPath), system].join(';')
  /** Exit code, and the npm commands it ran. */
  const start = () => {
    rmSync(join(dir, 'npm.log'), { force: true })
    const { status } = spawnSync(join(system, 'cmd.exe'), ['/d', '/s', '/c', `""${join(dir, 'start-web.bat')}""`], {
      cwd: work, env, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore',
    })
    return [status, readFileSync(join(dir, 'npm.log'), 'utf8').trim().split(/\r?\n/).map((line) => line.trim())]
  }
  const INSTALL = 'ci --no-audit --no-fund'
  const lock = (text) => writeFileSync(join(dir, 'package-lock.json'), text)

  // As after `git pull` over version 1: node_modules exists, but nothing says what it was made from.
  lock('version 2')
  mkdirSync(join(dir, 'node_modules'))
  writeFileSync(join(dir, 'node_modules', '.package-lock.json'), '{}')
  assert.deepEqual(start(), [0, [INSTALL, 'run web']])
  assert.deepEqual(start(), [0, ['run web']])

  lock('version 3')
  writeFileSync(join(dir, 'offline'), '')
  assert.deepEqual(start(), [1, [INSTALL]])
  assert.deepEqual(start(), [1, [INSTALL]])
  rmSync(join(dir, 'offline'))
  assert.deepEqual(start(), [0, [INSTALL, 'run web']])
  assert.deepEqual(start(), [0, ['run web']])
})
