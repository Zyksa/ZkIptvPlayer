// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { FfmpegStatus } from '@/contracts'

const MISSING: FfmpegStatus = { available: false, version: null, phase: 'idle', downloadedBytes: 0, totalBytes: 0, error: null }
const bridge = { ffmpegStatus: vi.fn<() => Promise<FfmpegStatus>>(), ensureFfmpeg: vi.fn<() => Promise<void>>() }
vi.mock('@/platform', () => ({ getPlatform: () => ({ desktop: bridge }) }))

/** Fresh modules, as at the next launch. */
const launch = () => {
  vi.resetModules()
  return import('./player-setup')
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  bridge.ffmpegStatus.mockReset().mockResolvedValue(MISSING)
  bridge.ensureFfmpeg.mockReset()
})
afterEach(() => vi.useRealTimers())

it('never starts by itself, then follows the download to its end', async () => {
  const setup = await launch()
  await setup.checkPlayerSetup()
  expect(bridge.ensureFfmpeg).not.toHaveBeenCalled()
  expect(setup.isPreparing.value).toBe(false)

  let finish = () => {}
  bridge.ensureFfmpeg.mockReturnValue(new Promise((resolve) => { finish = resolve }))
  const done = setup.preparePlayer()
  // Pressed twice, or from two places.
  void setup.preparePlayer()
  expect(bridge.ensureFfmpeg).toHaveBeenCalledTimes(1)
  expect(setup.isPreparing.value).toBe(true)
  bridge.ffmpegStatus.mockResolvedValue({ ...MISSING, phase: 'downloading', downloadedBytes: 60, totalBytes: 120 })
  await vi.advanceTimersByTimeAsync(500)
  expect(setup.playerSetup.value).toMatchObject({ phase: 'downloading', downloadedBytes: 60 })

  bridge.ffmpegStatus.mockResolvedValue({ ...MISSING, available: true, phase: 'done' })
  finish()
  expect(await done).toBe(true)
  expect(setup.isPreparing.value).toBe(false)
})

it('goes on following a preparation started before', async () => {
  bridge.ffmpegStatus.mockResolvedValue({ ...MISSING, phase: 'extracting' })
  bridge.ensureFfmpeg.mockReturnValue(new Promise(() => {}))
  const setup = await launch()
  await setup.checkPlayerSetup()
  expect(bridge.ensureFfmpeg).toHaveBeenCalledTimes(1)
  expect(setup.isPreparing.value).toBe(true)
})

it('keeps the reason of a failure, and can start again', async () => {
  const setup = await launch()
  await setup.checkPlayerSetup()
  bridge.ensureFfmpeg.mockRejectedValueOnce(new Error('no'))
  bridge.ffmpegStatus.mockResolvedValue({ ...MISSING, phase: 'error', error: 'Le disque est plein.' })
  expect(await setup.preparePlayer()).toBe(false)
  expect(setup.playerSetup.value).toMatchObject({ phase: 'error', error: 'Le disque est plein.' })

  bridge.ensureFfmpeg.mockResolvedValueOnce(undefined)
  bridge.ffmpegStatus.mockResolvedValue({ ...MISSING, available: true, phase: 'done' })
  expect(await setup.preparePlayer()).toBe(true)
})

it('remembers "Plus tard" at the next launch', async () => {
  const setup = await launch()
  expect(setup.isPutOff.value).toBe(false)
  setup.putOffPlayerSetup()
  const next = await launch()
  expect(next.isPutOff.value).toBe(true)

  // Started from a video after all: its failure must not stay silent.
  bridge.ensureFfmpeg.mockRejectedValueOnce(new Error('no'))
  await next.preparePlayer()
  expect(next.isPutOff.value).toBe(false)
})
