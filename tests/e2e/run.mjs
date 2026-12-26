// @ts-check
// Runs Playwright on a build. Build first: the tests never do it.
//   npm run test:e2e
//   node tests/e2e/run.mjs --dist dist-c1 tests/e2e/shell.spec.ts --headed
// Ports are always free ones, so several runs can work side by side. Runs that
// share a --dist folder also share test-results/<folder>: give each its own.

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { ROOT } from './harness.mjs'

const args = process.argv.slice(2)
let dist = 'dist'
const index = args.findIndex((arg) => arg === '--dist' || arg.startsWith('--dist='))
if (index >= 0) {
  const [flag] = args.splice(index, 1)
  dist = flag.includes('=') ? flag.slice('--dist='.length) : args.splice(index, 1)[0] ?? dist
}

const cli = createRequire(import.meta.url).resolve('@playwright/test/cli')
const child = spawn(process.execPath, [cli, 'test', ...args], {
  cwd: ROOT,
  stdio: 'inherit',
  env: { ...process.env, ZKPLAYER_TEST_DIST: dist },
})
child.on('exit', (code) => process.exit(code ?? 1))
