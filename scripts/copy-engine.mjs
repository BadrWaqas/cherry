// Copies the Stockfish WASM builds from node_modules into public/engine so Vite
// serves them as static files. Runs automatically before `dev` and `build`.
//
// The full-strength network is ~99 MB, which is too big to ship with the site,
// so only its small JS loader is copied; the .wasm is fetched from a CDN at
// runtime when the user turns on "Full engine" (see src/engine/config.ts).
// Set CHERRY_LOCAL_FULL_WASM=1 to also copy the full .wasm for offline use.
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'stockfish', 'bin')
const out = join(root, 'public', 'engine')

// Single-threaded builds only: Cherry runs several of them in parallel
// (see src/engine/browserEngine.ts for why).
const files = ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm', 'stockfish-19-single.js']
if (process.env.CHERRY_LOCAL_FULL_WASM === '1') files.push('stockfish-19-single.wasm')

mkdirSync(out, { recursive: true })
for (const f of files) {
  const from = join(src, f)
  const to = join(out, f)
  if (!existsSync(from)) throw new Error(`Missing engine file ${from}. Is the "stockfish" package installed?`)
  if (existsSync(to) && statSync(to).size === statSync(from).size) continue
  copyFileSync(from, to)
}
console.log(`engine: ${files.length} files ready in public/engine`)
