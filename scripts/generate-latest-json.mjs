// Writes the latest.json file read by the updater of the desktop version, next
// to the installers signed by sign-bundle.mjs.
//   node scripts/generate-latest-json.mjs <signed installers folder> [changelog]

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { BUNDLES, ROOT, version } from './desktop-bundles.mjs'
import { readReleaseNotesForVersion } from './release-notes.mjs'

const DOWNLOAD_URL = `https://github.com/Zyksa/ZkIptvPlayer/releases/download/v${version}`

const [dirArgument, changelog = join(ROOT, 'CHANGELOG.md')] = process.argv.slice(2)
if (!dirArgument) {
  console.error('Usage : node scripts/generate-latest-json.mjs <dossier des installeurs signés> [journal]')
  process.exit(1)
}
const dir = resolve(dirArgument)

// A missing entry would leave the users of that format without updates.
const missing = BUNDLES.flatMap(({ assetName }) => [assetName, `${assetName}.sig`]).filter((name) => !existsSync(join(dir, name)))
if (missing.length > 0) {
  console.error(`Fichiers introuvables dans ${dir} : ${missing.join(', ')}`)
  process.exit(1)
}

const platforms = Object.fromEntries(BUNDLES.flatMap(({ assetName, platforms }) => {
  const entry = {
    signature: readFileSync(join(dir, `${assetName}.sig`), 'utf8'),
    url: `${DOWNLOAD_URL}/${encodeURIComponent(assetName)}`,
  }
  return platforms.map((platform) => [platform, entry])
}))

const latest = {
  version: `v${version}`,
  notes: await readReleaseNotesForVersion(changelog, version),
  pub_date: new Date().toISOString(),
  platforms,
}
writeFileSync(join(dir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')
console.log(`latest.json : ${Object.keys(platforms).join(', ')}`)
