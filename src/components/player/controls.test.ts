// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, effectScope, ref, shallowReactive, shallowRef, type EffectScope } from 'vue'
import type { PlayerState } from '@/player/types'
import type { Player } from '@/player/usePlayer'
import PlayerControls from './PlayerControls.vue'
import { HIDE_AFTER_MS, useControls } from './useControls'

let scope: EffectScope
let bars: HTMLElement
beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<main tabindex="-1"><div><button aria-haspopup="menu" aria-expanded="false">Options</button></div></main>'
  bars = document.querySelector('div')!
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

function follow() {
  const isPlaying = ref(true)
  const isBusy = ref(false)
  const controls = scope.run(() => useControls({ root: shallowRef(bars), mayHide: () => isPlaying.value, isBusy: () => isBusy.value }))!
  return { ...controls, isPlaying, isBusy }
}
const wait = () => vi.advanceTimersByTime(HIDE_AFTER_MS)

it('hides the bars while the picture moves, until any key', async () => {
  const { isShown, isPlaying } = follow()
  wait()
  expect(isShown.value).toBe(false)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
  expect(isShown.value).toBe(true)
  isPlaying.value = false
  await Promise.resolve()
  wait()
  expect(isShown.value).toBe(true)
})

it('keeps them as long as a menu or a panel is open', () => {
  const { isShown, isBusy } = follow()
  const button = bars.querySelector('button')!
  button.setAttribute('aria-expanded', 'true')
  wait()
  expect(isShown.value).toBe(true)
  button.setAttribute('aria-expanded', 'false')
  isBusy.value = true
  wait()
  expect(isShown.value).toBe(true)
  isBusy.value = false
  wait()
  expect(isShown.value).toBe(false)
})

it('keeps them around the focus of the keyboard, not after a click', () => {
  const { isShown, show } = follow()
  const button = bars.querySelector('button')!
  button.focus()
  const visible = vi.spyOn(button, 'matches').mockReturnValue(true)
  wait()
  expect(isShown.value).toBe(true)
  visible.mockReturnValue(false)
  show()
  wait()
  expect(isShown.value).toBe(false)
  expect(document.activeElement).toBe(document.querySelector('main'))
})

it('draws only the progress again while the position moves', async () => {
  const state = shallowReactive<PlayerState>({
    phase: 'playing', kind: 'vod', paused: false, started: true, position: 10, duration: 100, seekable: true,
    volume: 1, muted: false, speed: 1, audioTracks: [], audioTrack: null, subtitleTracks: [], subtitleTrack: null,
    mode: 'remux', limited: false, failure: null, soundOnly: false, canTryAnother: false,
  })
  const player = {
    state, boost: { isOn: computed(() => false), toggle: vi.fn() }, isOpeningVlc: ref(false),
    fullscreen: { isFullscreen: ref(false), set: vi.fn(), toggle: vi.fn() },
    pictureInPicture: { isSupported: false, isActive: ref(false), toggle: vi.fn() },
  } as unknown as Player
  const view = mount(PlayerControls, {
    props: { player, step: 10, canZap: false, next: null, hasChannels: false, isChannelsOpen: false },
  })
  const { subTree } = view.vm.$
  state.position = 42
  await view.vm.$nextTick()
  expect(view.get('.player-time').text()).toContain('0:42 / 1:40')
  // The tree of the bar itself is the one drawn first.
  expect(view.vm.$.subTree).toBe(subTree)
  state.paused = true
  await view.vm.$nextTick()
  expect(view.vm.$.subTree).not.toBe(subTree)
})
