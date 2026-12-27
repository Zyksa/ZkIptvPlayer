// Copies the desktop installers to one folder, under their published name, and
// signs them for the updater.
//   node scripts/sign-bundle.mjs [bundles folder] [output folder]
//
// The Tauri CLI reads the key and its password from the environment. On its
// command line, any other process could read them.

import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, join, resolve } from 'node:path'
import { BUNDLES, ROOT } from './desktop-bundles.mjs'

const bundleDir = resolve(process.argv[2] ?? join(ROOT, 'src-tauri/target/release/bundle'))
const outDir = resolve(process.argv[3] ?? join(bundleDir, 'signed'))

function fail(message) {
  console.error(message)
  process.exit(1)
}

const env = { ...process.env }
if (!env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
  // The key of the project has no password, and the installed applications only trust that key.
  // Without this variable, the CLI would ask for the password and wait.
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ''
  console.warn('TAURI_SIGNING_PRIVATE_KEY_PASSWORD est vide : la clé est utilisée sans mot de passe.')
}
if (env.TAURI_SIGNING_PRIVATE_KEY) {
  // The CLI rejects both at once.
  delete env.TAURI_SIGNING_PRIVATE_KEY_PATH
} else {
  delete env.TAURI_SIGNING_PRIVATE_KEY
  env.TAURI_SIGNING_PRIVATE_KEY_PATH ||= join(ROOT, 'src-tauri/tauri.key')
  if (!existsSync(env.TAURI_SIGNING_PRIVATE_KEY_PATH)) {
    fail('Aucune clé de signature : définissez TAURI_SIGNING_PRIVATE_KEY, ou placez la clé dans src-tauri/tauri.key.')
  }
}

const files = existsSync(bundleDir)
  ? readdirSync(bundleDir, { recursive: true }).map((file) => join(bundleDir, file)).filter((file) => !file.startsWith(outDir))
  : []
const found = BUNDLES.flatMap(({ buildName, assetName }) => {
  const source = files.find((file) => basename(file) === buildName)
  return source ? [{ source, assetName }] : []
})
if (found.length === 0) fail(`Aucun installeur à signer dans ${bundleDir}.`)

const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js')
mkdirSync(outDir, { recursive: true })
for (const { source, assetName } of found) {
  const target = join(outDir, assetName)
  copyFileSync(source, target)
  execFileSync(process.execPath, [cli, 'signer', 'sign', target], { env, stdio: 'inherit' })
}
console.log(`${found.length} installeur(s) signé(s) dans ${outDir}`)
