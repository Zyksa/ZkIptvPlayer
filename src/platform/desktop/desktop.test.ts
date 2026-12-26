import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke, check, relaunch } = vi.hoisted(() => ({ invoke: vi.fn(), check: vi.fn(), relaunch: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch }))

import { createDesktopPlatform } from './index'
import { createAppUpdater } from './updates'

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('commands', () => {
  it('uses the names and arguments of the Rust side', async () => {
    invoke.mockResolvedValue(new ArrayBuffer(2))
    const { fetchBytes, desktop, openExternal } = createDesktopPlatform()
    expect((await fetchBytes('http://a/')).byteLength).toBe(2)
    await desktop!.closeStream('s1')
    await desktop!.openInVlc('http://a/1.ts', 12)
    await desktop!.window.setFullscreen(true)
    await openExternal('https://b/')
    expect(invoke.mock.calls).toEqual([
      ['fetch_provider', { url: 'http://a/' }],
      ['close_stream', { sessionId: 's1' }],
      ['open_in_vlc', { url: 'http://a/1.ts', startAt: 12 }],
      ['window_set_fullscreen', { value: true }],
      ['open_external_url', { url: 'https://b/' }],
    ])
  })

  it('turns a refusal into an AppError, and stops waiting when cancelled', async () => {
    invoke.mockRejectedValueOnce({ code: 'http', status: 403 })
    const { fetchBytes } = createDesktopPlatform()
    await expect(fetchBytes('http://a/')).rejects.toMatchObject({ code: 'http', status: 403 })

    invoke.mockReturnValueOnce(new Promise(() => undefined))
    const abort = new AbortController()
    const work = fetchBytes('http://a/', { signal: abort.signal })
    abort.abort()
    await expect(work).rejects.toMatchObject({ code: 'cancelled' })
  })
})

describe('updates', () => {
  function fakeUpdate() {
    return { version: '2.0.0', body: 'Notes', download: vi.fn(), install: vi.fn(), close: vi.fn().mockResolvedValue(undefined) }
  }

  it('installs the update found by the only check, in two separate steps', async () => {
    const update = fakeUpdate()
    check.mockResolvedValue(update)
    const updater = createAppUpdater()
    await updater.install()
    expect(updater.state.value.phase).toBe('idle')

    await updater.check()
    expect(updater.state.value).toEqual({ phase: 'available', update: { version: '2.0.0', notes: 'Notes' } })
    update.download.mockImplementation(async (onEvent) => {
      onEvent({ event: 'Started', data: { contentLength: 100 } })
      onEvent({ event: 'Progress', data: { chunkLength: 40 } })
      expect(updater.state.value).toMatchObject({ phase: 'downloading', receivedBytes: 40, totalBytes: 100 })
      onEvent({ event: 'Finished' })
      // The signature is not checked yet: installing now has to be impossible.
      expect(updater.state.value.phase).toBe('downloading')
    })
    await updater.download()
    expect(updater.state.value.phase).toBe('downloaded')
    expect(update.install).not.toHaveBeenCalled()
    await updater.install()
    expect(updater.state.value.phase).toBe('installed')
    await updater.restart()
    expect([check, update.install, relaunch].map((mock) => mock.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('never rejects, and can try the failed step again', async () => {
    const update = fakeUpdate()
    check.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(update)
    update.download.mockRejectedValueOnce(new Error('cut'))
    update.install.mockRejectedValueOnce(new Error('refused'))
    relaunch.mockRejectedValueOnce('not allowed')
    const updater = createAppUpdater()
    for (const step of ['check', 'download', 'install', 'restart'] as const) {
      await updater[step]()
      expect(updater.state.value).toMatchObject({ phase: 'failed', step })
      await updater[step]()
      expect(updater.state.value.phase).not.toBe('failed')
    }
  })
})
