// @ts-check
// Version of the application, and latest one published on GitHub.

import { readFileSync } from 'node:fs'

const LATEST_RELEASE_URL = 'https://api.github.com/repos/Zyksa/ZkIptvPlayer/releases/latest'
const TIMEOUT_MS = 5_000
const SUCCESS_LIFETIME_MS = 24 * 60 * 60 * 1000
const FAILURE_LIFETIME_MS = 10 * 60 * 1000

/** @typedef {{ latestVersion: string | null, releaseUrl: string | null }} LatestRelease */

/** @type {LatestRelease} */
const UNKNOWN = { latestVersion: null, releaseUrl: null }

/** @param {URL} [root] Folder that holds server/. */
export function readVersion(root = new URL('../', import.meta.url)) {
  for (const name of ['version.json', 'package.json']) {
    try {
      const { version } = JSON.parse(readFileSync(new URL(name, root), 'utf8'))
      if (typeof version === 'string') return version
    } catch {
      // version.json only exists in the published archive, which has no package.json.
    }
  }
  return '0.0.0'
}

/** @param {typeof globalThis.fetch} fetch @returns {Promise<LatestRelease>} */
async function readLatestRelease(fetch) {
  try {
    const response = await fetch(LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ZkPlayer' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) return UNKNOWN
    const { tag_name: tag, html_url: url } = await response.json()
    const version = /^v?(\d+\.\d+\.\d+[\w.-]*)$/.exec(String(tag))?.[1]
    if (!version || !String(url).startsWith('https://github.com/')) return UNKNOWN
    return { latestVersion: version, releaseUrl: String(url) }
  } catch {
    // Offline, or GitHub refuses: knowing the latest version is optional.
    return UNKNOWN
  }
}

/** @param {{ checkUpdates: boolean, version?: string, fetch?: typeof globalThis.fetch }} options */
export function createAppInfo({ checkUpdates, version = readVersion(), fetch = globalThis.fetch }) {
  /** @type {Promise<LatestRelease> | null} */
  let latest = null
  let expiresAt = 0

  return async function appInfo() {
    if (!checkUpdates) return { version, ...UNKNOWN }
    if (!latest || Date.now() >= expiresAt) {
      latest = readLatestRelease(fetch)
      expiresAt = Date.now() + SUCCESS_LIFETIME_MS
      const { latestVersion } = await latest
      if (latestVersion === null) expiresAt = Date.now() + FAILURE_LIFETIME_MS
    }
    return { version, ...await latest }
  }
}
