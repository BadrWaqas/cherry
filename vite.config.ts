/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // The opening book (~950 kB raw, ~120 kB gzipped) is its own lazily loaded chunk.
  build: {
    chunkSizeWarningLimit: 1000,
    // bench.html is a speed-test page, not linked from the app.
    rollupOptions: { input: { main: 'index.html', bench: 'bench.html' } },
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
  },
})
