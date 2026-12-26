import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import path from 'path'

// Kept apart from vite.config.ts, which mounts the API that drives the real VLC.
// Tests run in Node. A component test asks for a DOM with this first line:
//   // @vitest-environment happy-dom
export default defineConfig({
  plugins: [vue()],
  define: {
    __APP_VERSION__: JSON.stringify('0.0.0-test'),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'tests/fixtures/**/*.test.ts'],
    exclude: ['.claude/**', 'tests/e2e/**', 'dist/**', 'node_modules/**'],
  },
})
