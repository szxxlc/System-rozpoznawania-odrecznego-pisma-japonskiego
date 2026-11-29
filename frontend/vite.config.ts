import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const sharedDir = fileURLToPath(new URL('../shared', import.meta.url))
const docsDir = fileURLToPath(new URL('../docs', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@shared': sharedDir, '@docs': docsDir },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
  },
  server: {
    proxy: { '/api': 'http://localhost:8000' },
    // the dev server must be allowed to serve ../shared and ../docs
    fs: { allow: ['..'] },
  },
})
