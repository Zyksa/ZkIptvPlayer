// Tests of the release scripts: npm run test:scripts
// Every Git command runs in a temporary repository, never in this one.

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

const VERSION_FILES = ['package.json', 'package-lock.json']

/** A repository with the real version files, and a bare remote that must never receive anything. */
function createRepository(name) {
  const dir = join(work, name)
  const remote = `${dir}-remote`
  mkdirSync(dir)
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
  const versions = () => VERSION_FILES.map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')).version)
  for (const file of VERSION_FILES) {
    const path = join(dir, file)
    const current = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(`"${current}"`, '"99.0.0"'))
  }
  git('add', '.')
  git('commit', '--quiet', '-m', 'start')
  return { dir, remote, git, bump, versions }
}

test('bump-version writes the same version in both files, commits and tags locally', () => {
  const { git, bump, versions, remote } = createRepository('patch')
  const { code, output } = bump('patch')
  assert.equal(code, 0, output)
  assert.deepEqual(versions(), Array(2).fill('99.0.1'))
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(git('rev-parse', 'v99.0.1'), git('rev-parse', 'HEAD'))
  assert.match(output, /git push origin main/)
  assert.match(output, /git push origin v99\.0\.1/)
  assert.equal(execFileSync('git', ['--git-dir', remote, 'for-each-ref'], { encoding: 'utf8' }), '')
})

test('bump-version accepts minor and an explicit number', () => {
  const minor = createRepository('minor')
  assert.equal(minor.bump('minor').code, 0)
  assert.deepEqual(minor.versions(), Array(2).fill('99.1.0'))
  const explicit = createRepository('explicit')
  assert.equal(explicit.bump('99.1.0').code, 0)
  assert.deepEqual(explicit.versions(), Array(2).fill('99.1.0'))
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
  assert.deepEqual(versions(), Array(2).fill('99.0.0'))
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
      assert.deepEqual(repository.versions(), Array(2).fill('99.0.0'))
      assert.equal(repository.git('rev-parse', 'HEAD'), head)
      assert.equal(repository.git('show-ref', '--heads', '--tags'), tags)
    })
  }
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
