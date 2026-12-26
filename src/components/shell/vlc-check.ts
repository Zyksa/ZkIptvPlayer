import { onScopeDispose, readonly, ref, shallowRef } from 'vue'
import type { VlcCheck } from '@/contracts'
import { getPlatform } from '@/platform'

export const VLC_DOWNLOAD_URL = 'https://www.videolan.org/vlc/'

const check = shallowRef<VlcCheck | null>(null)
const isChecking = ref(false)

/** Web mode. null until the first answer. */
export const vlcCheck = readonly(check)
export const isCheckingVlc = readonly(isChecking)

export async function checkVlc(): Promise<VlcCheck | null> {
  const remote = getPlatform().vlc
  if (!remote || isChecking.value) return check.value
  isChecking.value = true
  try {
    check.value = await remote.check()
  } catch {
    // The local server does not answer: another banner says so.
  } finally {
    isChecking.value = false
  }
  return check.value
}

/** Once, in the root component. Someone who comes back from installing VLC has nothing to press. */
export function trackVlc(): void {
  if (!getPlatform().vlc) return
  void checkVlc()
  const onVisible = () => {
    if (document.visibilityState === 'visible' && check.value?.installed === false) void checkVlc()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  onScopeDispose(() => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onVisible)
  })
}
