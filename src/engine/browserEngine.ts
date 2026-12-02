import { UciEngine } from './uciEngine'
import type { Engine, UciTransport } from './types'

export type EngineStrength = 'lite' | 'full'

/**
 * The full network is ~99 MB, too large to deploy with the site, so its .wasm
 * is loaded from a CDN that serves it with CORS. Override with
 * VITE_FULL_ENGINE_WASM_URL (e.g. to self-host it).
 */
const FULL_WASM_URL: string =
  import.meta.env.VITE_FULL_ENGINE_WASM_URL ?? 'https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-single.wasm'

/**
 * Cherry runs several *single-threaded* engines side by side, each analysing
 * different positions, instead of one multi-threaded engine. At a fixed depth
 * multi-threaded Stockfish (Lazy SMP) searched up to 16x more nodes and was
 * several times slower in testing, and its results vary run to run. Single-
 * threaded engines also need no SharedArrayBuffer, so no COOP/COEP headers:
 * Cherry works on any static host.
 */
export interface EngineChoice {
  strength: EngineStrength
  /** How many engines to run in parallel. */
  workers: number
  scriptUrl: string
  /** Remote .wasm to download first (full network only). */
  wasmUrl: string | null
  hashMb: number
  label: string
}

export function chooseEngine(strength: EngineStrength): EngineChoice {
  const cores = navigator.hardwareConcurrency || 2
  // Leave a core for the page. The full network uses ~100 MB per engine, so cap it lower.
  const maxWorkers = strength === 'lite' ? 6 : 2
  const workers = Math.max(1, Math.min(cores - 1, maxWorkers))
  const base = `${import.meta.env.BASE_URL}engine/`
  let scriptUrl: string
  let wasmUrl: string | null = null
  if (strength === 'lite') {
    scriptUrl = `${base}stockfish-19-lite-single.js`
  } else {
    wasmUrl = FULL_WASM_URL
    // The engine script reads its .wasm location from the URL hash.
    scriptUrl = `${base}stockfish-19-single.js#${encodeURIComponent(FULL_WASM_URL)}`
  }
  const label = `Stockfish 19 ${strength === 'lite' ? 'Lite' : 'Full'} · ${workers} engine${workers > 1 ? 's' : ''} in parallel`
  return { strength, workers, scriptUrl, wasmUrl, hashMb: 32, label }
}

const prefetched = new Set<string>()

/**
 * Downloads the full network's .wasm with progress before starting the
 * workers; their own requests are then served from the browser cache. Lite
 * engines are small and served locally, so this is a no-op for them.
 */
export async function prefetchEngine(choice: EngineChoice, onProgress: (percent: number | null) => void): Promise<void> {
  const url = choice.wasmUrl
  if (!url || prefetched.has(url)) return
  let res: Response
  try {
    res = await fetch(url, { mode: 'cors' })
  } catch {
    throw new Error('Couldn’t download the full engine. Check your connection, or switch to the Lite engine.')
  }
  if (!res.ok || !res.body) throw new Error(`Couldn’t download the full engine (HTTP ${res.status}).`)
  const total = Number(res.headers.get('content-length')) || 0
  const reader = res.body.getReader()
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    loaded += value.byteLength
    onProgress(total ? Math.min(1, loaded / total) : null)
  }
  prefetched.add(url)
}

class WorkerTransport implements UciTransport {
  private worker: Worker
  constructor(url: string) {
    this.worker = new Worker(url)
  }
  onError(listener: (message: string) => void): void {
    this.worker.addEventListener('error', (e: ErrorEvent) => {
      e.preventDefault()
      listener(e.message || 'The engine failed to load. Check your connection and try again.')
    })
  }
  send(command: string): void {
    this.worker.postMessage(command)
  }
  onLine(listener: (line: string) => void): void {
    this.worker.addEventListener('message', (e: MessageEvent) => {
      // The engine also posts download-progress objects; only strings are UCI.
      if (typeof e.data === 'string') listener(e.data)
    })
  }
  terminate(): void {
    this.worker.terminate()
  }
}

/** Starts `choice.workers` engines in Web Workers. */
export function createEnginePool(choice: EngineChoice): Engine[] {
  return Array.from(
    { length: choice.workers },
    (_, i) => new UciEngine(new WorkerTransport(choice.scriptUrl), { name: `${choice.label} #${i + 1}`, hashMb: choice.hashMb }),
  )
}
