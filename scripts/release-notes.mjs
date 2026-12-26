// Notes of one version, read from CHANGELOG.md.
//   node scripts/release-notes.mjs <version>

import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export async function readReleaseNotesForVersion(changelogPath, version) {
  const changelog = await readFile(changelogPath, 'utf8')
  const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const lines = changelog.split(/\r?\n/)
  const sectionHeader = new RegExp(`^## \\[${escapedVersion}\\](?:\\s|$)`)
  const sectionStart = lines.findIndex(line => sectionHeader.test(line))
  const nextSection = sectionStart >= 0
    ? lines.findIndex((line, index) => index > sectionStart && /^## \[/.test(line))
    : -1
  const sectionEnd = nextSection >= 0 ? nextSection : lines.length
  const notes = sectionStart >= 0
    ? lines.slice(sectionStart + 1, sectionEnd).join('\n').trim()
    : ''

  if (!notes) {
    throw new Error(`Aucune entrée trouvée pour la version ${version} dans CHANGELOG.md`)
  }

  return notes
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await readReleaseNotesForVersion('CHANGELOG.md', process.argv[2] ?? ''))
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
