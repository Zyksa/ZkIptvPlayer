// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { useAudioBoost } from './useAudioBoost'

afterEach(() => { vi.unstubAllGlobals() })

it('takes the sound out of the video only once the amplifier runs', async () => {
  const node = () => ({ connect: vi.fn((next: unknown) => next), disconnect: vi.fn(), gain: { value: 1 } })
  const source = node()
  const contexts: FakeContext[] = []
  class FakeContext extends EventTarget {
    state = 'suspended'
    destination = {}
    isAllowed = false
    createMediaElementSource = vi.fn(() => source)
    createGain = node
    createDynamicsCompressor = () => ({ ...node(), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} })
    close = vi.fn(async () => {})
    constructor() {
      super()
      contexts.push(this)
    }
    async resume() {
      if (!this.isAllowed) return
      this.state = 'running'
      this.dispatchEvent(new Event('statechange'))
    }
  }
  vi.stubGlobal('AudioContext', FakeContext)

  const video = document.createElement('video')
  const enabled = ref(false)
  const scope = effectScope()
  scope.run(() => useAudioBoost(shallowRef(video), enabled))
  await nextTick()
  expect(contexts).toHaveLength(0)

  enabled.value = true
  await nextTick()
  const [context] = contexts
  expect(context.createMediaElementSource).not.toHaveBeenCalled()

  // The browser now accepts sound: tried again when playback starts.
  context.isAllowed = true
  video.dispatchEvent(new Event('playing'))
  expect(context.createMediaElementSource).toHaveBeenCalledOnce()

  enabled.value = false
  await nextTick()
  expect(source.connect).toHaveBeenLastCalledWith(context.destination)
  scope.stop()
  expect(context.close).toHaveBeenCalledOnce()
})
