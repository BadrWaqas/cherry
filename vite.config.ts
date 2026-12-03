/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/**
 * Social previews need absolute URLs, but the production address isn't fixed,
 * so it's read at build time: SITE_URL if set, otherwise the production domain
 * Vercel provides. Without either (local builds), og:url is dropped and the
 * image path stays relative.
 */
function siteUrl(): Plugin {
  const fromVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  const url = (process.env.SITE_URL ?? (fromVercel ? `https://${fromVercel}` : '')).replace(/\/+$/, '')
  return {
    name: 'cherry-site-url',
    transformIndexHtml(html) {
      const out = url ? html : html.replace(/\s*<meta property="og:url"[^>]*>/, '')
      return out.replaceAll('%SITE_URL%', url)
    },
  }
}

export default defineConfig({
  plugins: [react(), siteUrl()],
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
