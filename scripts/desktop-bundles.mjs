// Installers of the desktop version that the updater can install, named as published.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))

export const { productName, version } = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'))

/**
 * The updater looks for `<os>-<arch>-<format>`, then for `<os>-<arch>`. Version
 * 1.1.4 and older only know the second form.
 */
export const BUNDLES = [
  { suffix: 'x64-setup.exe', platforms: ['windows-x86_64-nsis', 'windows-x86_64'] },
  { suffix: 'amd64.AppImage', platforms: ['linux-x86_64-appimage', 'linux-x86_64'] },
  { suffix: 'amd64.deb', platforms: ['linux-x86_64-deb'] },
].map(({ suffix, platforms }) => {
  const buildName = `${productName}_${version}_${suffix}`
  // GitHub replaces the spaces of file names with dots.
  return { buildName, assetName: buildName.replaceAll(' ', '.'), platforms }
})
