import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'
import { createApiHandler, createSystemVlc } from './server/web-server.mjs'
import packageJson from './package.json'

// Mounts the web-mode API (catalog relay + "open in VLC") on the Vite dev
// server, so `npm run dev` in a plain browser behaves like `npm run web`.
const webModeApi = (): Plugin => ({
  name: 'zkplayer-web-mode-api',
  configureServer(server) {
    const vlc = createSystemVlc()
    const handleApi = createApiHandler({ vlc })
    server.httpServer?.on('close', () => vlc.dispose())
    server.middlewares.use((req, res, next) => {
      handleApi(req, res)
        .then((handled: boolean) => { if (!handled) next() })
        .catch(next)
    })
  },
})

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue(), webModeApi()],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    // Only hls.js is larger than the default limit, and it loads on demand.
    chunkSizeWarningLimit: 600,
  },
  // Vite options tailored for Tauri development
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Loopback only: the dev server also exposes the relay and "open in VLC".
    host: '127.0.0.1',
    watch: {
      // Ignore src-tauri so Vite watcher doesn't lock target build files on Windows
      ignored: ['**/src-tauri/**'],
    },
  },
})
