import type { DesktopBridge } from '@/contracts'
import { run } from './commands'

const currentWindow = async () => (await import('@tauri-apps/api/window')).getCurrentWindow()

export const desktopWindow: DesktopBridge['window'] = {
  minimize: () => run('window_minimize'),
  toggleMaximize: () => run('window_toggle_maximize'),
  close: () => run('window_close'),
  setFullscreen: (value) => run('window_set_fullscreen', { value }),
  isFullscreen: () => run<boolean>('window_is_fullscreen'),
  onCloseRequested: async (handler) => (await currentWindow()).onCloseRequested(() => {
    try {
      handler()
    } catch (error) {
      // Tauri closes the window after the handler: an exception would keep it open for ever.
      console.error('[window] close handler failed:', error instanceof Error ? error.name : 'unknown')
    }
  }),
  onResized: async (handler) => (await currentWindow()).onResized(() => handler()),
}
