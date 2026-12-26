// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowReactive } from 'vue'
import type { SavedMedia } from '@/contracts'
import type { PlayerState } from './types'
import { usePlayerProgress } from './usePlayerProgress'

const media = (id: string): SavedMedia => ({ key: `movie:${id}`, kind: 'movie', id, title: id })

function setup() {
  const state = shallowReactive({ kind: 'vod', phase: 'opening', started: false, position: 0, duration: 7_200 } as PlayerState)
  const history = { recordStart: vi.fn(), recordProgress: vi.fn() }
  const unlisten = vi.fn()
  let closeWindow = () => {}
  const scope = effectScope()
  const progress = scope.run(() => usePlayerProgress({
    state, history, onCloseRequested: async (handler) => { closeWindow = handler; return unlisten },
  }))!
  const saved = () => history.recordProgress.mock.calls.map(([{ id }, position, duration]) => [id, position, duration])
  return { state, history, progress, scope, unlisten, saved, closeWindow: () => closeWindow() }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it('counts a content as played at its first image only', () => {
  const { state, history, progress, saved } = setup()
  progress.follow(media('a'))
  state.position = 600
  progress.save()
  expect(history.recordStart).not.toHaveBeenCalled()
  expect(saved()).toEqual([])
  state.started = true
  expect(history.recordStart).toHaveBeenCalledExactlyOnceWith(media('a'))
})

it('saves every 10 seconds, at a pause, at the end and when the page goes away', async () => {
  const { state, progress, saved, closeWindow } = setup()
  progress.follow(media('a'))
  state.started = true
  for (let second = 1; second <= 25; second++) {
    vi.advanceTimersByTime(1_000)
    state.position = second
    await nextTick()
  }
  expect(saved().map(([, position]) => position)).toEqual([10, 20])

  state.phase = 'paused'
  await nextTick()
  state.position = 26
  window.dispatchEvent(new Event('pagehide'))
  state.position = 27
  closeWindow()
  expect(saved().slice(2).map(([, position]) => position)).toEqual([25, 26, 27])

  Object.assign(state, { duration: null, phase: 'ended', position: 90 })
  await nextTick()
  expect(saved().at(-1)).toEqual(['a', 90, 90])
})

it('saves the previous content before the next one, and the last one when the player goes away', async () => {
  const { state, progress, scope, unlisten, saved } = setup()
  progress.follow(media('a'))
  state.started = true
  state.position = 100
  progress.follow(media('b'))
  state.started = false
  state.position = 0
  state.started = true
  state.position = 50
  await Promise.resolve()
  scope.stop()
  expect(saved()).toEqual([['a', 100, 7_200], ['b', 50, 7_200]])
  expect(unlisten).toHaveBeenCalledOnce()
})

it('has no position to keep for a channel', () => {
  const { state, progress, saved } = setup()
  progress.follow(media('a'))
  Object.assign(state, { kind: 'live', started: true, position: 500 })
  progress.save()
  expect(saved()).toEqual([])
})
