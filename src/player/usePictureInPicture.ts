import { onScopeDispose, readonly, ref, watch, type Ref } from 'vue'

export interface PictureInPicture {
  /** The button is only worth showing when true. */
  isSupported: boolean
  isActive: Readonly<Ref<boolean>>
  toggle(): Promise<void>
}

export function usePictureInPicture(video: Readonly<Ref<HTMLVideoElement | null>>): PictureInPicture {
  const isActive = ref(false)
  const refresh = () => { isActive.value = video.value !== null && document.pictureInPictureElement === video.value }

  watch(video, (element, _previous, onCleanup) => {
    refresh()
    if (!element) return
    element.addEventListener('enterpictureinpicture', refresh)
    element.addEventListener('leavepictureinpicture', refresh)
    onCleanup(() => {
      element.removeEventListener('enterpictureinpicture', refresh)
      element.removeEventListener('leavepictureinpicture', refresh)
    })
  }, { immediate: true, flush: 'post' })

  async function toggle() {
    try {
      if (isActive.value) await document.exitPictureInPicture()
      else await video.value?.requestPictureInPicture()
    } catch {
      // No image yet, or refused by the system: nothing changed.
    }
    refresh()
  }

  onScopeDispose(() => { if (isActive.value) void document.exitPictureInPicture().catch(() => {}) })

  return { isSupported: document.pictureInPictureEnabled === true, isActive: readonly(isActive), toggle }
}
