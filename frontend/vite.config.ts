import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const sharedDir = fileURLToPath(new URL('../shared', import.meta.url))
const docsDir = fileURLToPath(new URL('../docs', import.meta.url))

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // sent as `app_version` with every sample
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: { '@shared': sharedDir, '@docs': docsDir },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    // one jsdom per worker is CPU-heavy: with a worker per core, files starve each other and
    // UI-flow tests hit the 5 s timeout (48 s total vs 19 s with 4 workers)
    maxWorkers: 4,
  },
  server: {
    proxy: { '/api': 'http://localhost:8000' },
    // the dev server must be allowed to serve ../shared and ../docs
    fs: { allow: ['..'] },
  },
})
