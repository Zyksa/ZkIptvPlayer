import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAppInfo, readVersion } from './info.mjs'

afterEach(() => vi.useRealTimers())

const RELEASE = { tag_name: 'v2.1.0', html_url: 'https://github.com/Zyksa/ZkIptvPlayer/releases/tag/v2.1.0' }
const github = (body: unknown = RELEASE, status = 200) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }))
const NOTHING = { version: '2.0.0', latestVersion: null, releaseUrl: null }

describe('readVersion', () => {
  it('prefers version.json, written in the archive, to package.json', () => {
    const root = mkdtempSync(join(tmpdir(), 'zk-info-'))
    const base = pathToFileURL(`${root}/`)
    mkdirSync(join(root, 'server'))
    expect(readVersion(base)).toBe('0.0.0')
    writeFileSync(join(root, 'package.json'), '{"version":"1.0.0"}')
    expect(readVersion(base)).toBe('1.0.0')
    writeFileSync(join(root, 'version.json'), '{"version":"2.0.0"}')
    expect(readVersion(base)).toBe('2.0.0')
    rmSync(root, { recursive: true, force: true })
  })
})

describe('createAppInfo', () => {
  it('never calls GitHub unless asked to', async () => {
    const fetch = github()
    expect(await createAppInfo({ version: '2.0.0', checkUpdates: false, fetch })()).toEqual(NOTHING)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('keeps the latest release for 24 hours', async () => {
    vi.useFakeTimers()
    const fetch = github()
    const info = createAppInfo({ version: '2.0.0', checkUpdates: true, fetch })
    const expected = { version: '2.0.0', latestVersion: '2.1.0', releaseUrl: RELEASE.html_url }
    expect(await Promise.all([info(), info()])).toEqual([expected, expected])
    vi.advanceTimersByTime(24 * 3600_000 - 1)
    await info()
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    await info()
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('answers null values when GitHub fails, and tries again 10 minutes later', async () => {
    vi.useFakeTimers()
    const fetch = github({}, 403)
    const info = createAppInfo({ version: '2.0.0', checkUpdates: true, fetch })
    expect(await info()).toEqual(NOTHING)
    await info()
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(600_000)
    fetch.mockRejectedValueOnce(new TypeError('fetch failed'))
    expect(await info()).toEqual(NOTHING)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('refuses a release it cannot trust', async () => {
    for (const release of [{ ...RELEASE, html_url: 'javascript:alert(1)' }, { ...RELEASE, tag_name: 'nightly' }]) {
      expect(await createAppInfo({ version: '2.0.0', checkUpdates: true, fetch: github(release) })()).toEqual(NOTHING)
    }
  })
})
