// Prepares a release: writes the version everywhere, commits and tags locally.
// Never pushes: it prints the commands to run.
//   node scripts/bump-version.mjs <patch|minor|major|x.y.z> [--dry-run]

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { readReleaseNotesForVersion } from './release-notes.mjs'

const VERSION = /"version": "[^"]+"/
/** Patterns to rewrite in each file, in order. */
const VERSION_FILES = {
  'package.json': [VERSION],
  // The version of the project appears twice, before the versions of its dependencies.
  'package-lock.json': [VERSION, /(?<="packages": \{\s+"": \{[^}]*?)"version": "[^"]+"/],
  'src-tauri/tauri.conf.json': [VERSION],
  'src-tauri/Cargo.toml': [/(?<=^version = )"[^"]+"/m],
  'src-tauri/Cargo.lock': [/(?<=name = "zkplayer-desktop"\r?\nversion = )"[^"]+"/],
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()

function nextVersion(current, request) {
  const [major, minor, patch] = current.split('.').map(Number)
  if (request === 'major') return `${major + 1}.0.0`
  if (request === 'minor') return `${major}.${minor + 1}.0`
  if (request === 'patch') return `${major}.${minor}.${patch + 1}`
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(request ?? '')) {
    fail('Usage : node scripts/bump-version.mjs <patch|minor|major|x.y.z> [--dry-run]')
  }
  const wanted = request.split('.').map(Number)
  const difference = [wanted[0] - major, wanted[1] - minor, wanted[2] - patch].find((value) => value !== 0) ?? 0
  if (difference === 0) fail(`La version est déjà ${request}. Pour la publier : git tag v${request}`)
  if (difference < 0) fail(`La version ${request} est plus ancienne que la version actuelle, ${current}.`)
  return request
}

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const [request] = args.filter((arg) => arg !== '--dry-run')
const current = JSON.parse(readFileSync('package.json', 'utf8')).version
const version = nextVersion(current, request)
const tag = `v${version}`

if (git('tag', '--list', tag)) fail(`L'étiquette ${tag} existe déjà. Une étiquette publiée ne se déplace pas : choisissez un autre numéro.`)
const unexpected = git('status', '--porcelain').split('\n').filter((line) => line && line.slice(3) !== 'CHANGELOG.md')
if (unexpected.length > 0) fail(`Ces changements ne sont pas enregistrés dans Git :\n${unexpected.join('\n')}`)
await readReleaseNotesForVersion('CHANGELOG.md', version).catch((error) => fail(error.message))

const contents = Object.entries(VERSION_FILES).map(([file, patterns]) => {
  let text = readFileSync(file, 'utf8')
  for (const pattern of patterns) {
    if (!pattern.test(text)) fail(`Version introuvable dans ${file}.`)
    text = text.replace(pattern, (match) => (match.startsWith('"version"') ? `"version": "${version}"` : `"${version}"`))
  }
  return { file, text }
})

if (dryRun) {
  console.log(`Simulation : ${current} deviendrait ${version} dans ${Object.keys(VERSION_FILES).join(', ')}, avec l'étiquette ${tag}.`)
} else {
  for (const { file, text } of contents) writeFileSync(file, text)
  git('add', '--', 'CHANGELOG.md', ...Object.keys(VERSION_FILES))
  git('commit', '--quiet', '-m', `chore(release): bump version to ${version}`)
  git('tag', tag)
  console.log(`Version ${version} enregistrée et étiquetée sur cet ordinateur. Rien n'a été envoyé.`)
}
console.log(`\nPour la publier :\n  git push origin ${git('branch', '--show-current')}\n  git push origin ${tag}`)
