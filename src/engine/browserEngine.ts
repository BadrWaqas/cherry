import { UciEngine } from './uciEngine'
import type { Engine, UciTransport } from './types'

export type EngineStrength = 'lite' | 'full'

/**
 * The full network is ~99 MB, too large to deploy with the site, so its .wasm
 * is loaded from a CDN that serves it with CORS + CORP headers (required on a
 * cross-origin isolated page). Override with VITE_FULL_ENGINE_WASM_URL.
 */
const FULL_WASM_URL =
  import.meta.env.VITE_FULL_ENGINE_WASM_URL ?? 'https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-single.wasm'
const FULL_WASM_URL_THREADED =
  import.meta.env.VITE_FULL_ENGINE_WASM_URL_THREADED ?? 'https://unpkg.com/stockfish@19.0.1/bin/stockfish-19.wasm'

export interface EngineChoice {
  strength: EngineStrength
  threaded: boolean
  threads: number
  scriptUrl: string
  label: string
}

/** Multi-threading needs SharedArrayBuffer, which requires cross-origin isolation. */
export function canUseThreads(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true
}

export function chooseEngine(strength: EngineStrength): EngineChoice {
  const threaded = canUseThreads()
  const cores = navigator.hardwareConcurrency || 2
  const threads = threaded ? Math.max(1, Math.min(cores - 1, 8)) : 1
  const base = `${import.meta.env.BASE_URL}engine/`
  let scriptUrl: string
  if (strength === 'lite') {
    scriptUrl = base + (threaded ? 'stockfish-19-lite.js' : 'stockfish-19-lite-single.js')
  } else {
    const file = threaded ? 'stockfish-19.js' : 'stockfish-19-single.js'
    const wasm = threaded ? FULL_WASM_URL_THREADED : FULL_WASM_URL
    // The engine script reads its .wasm location from the URL hash.
    scriptUrl = `${base}${file}#${encodeURIComponent(wasm)}`
  }
  const label = `Stockfish 19 ${strength === 'lite' ? 'Lite' : 'Full'} · ${threads} thread${threads > 1 ? 's' : ''}`
  return { strength, threaded, threads, scriptUrl, label }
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

export function createBrowserEngine(choice: EngineChoice): Engine {
  return new UciEngine(new WorkerTransport(choice.scriptUrl), {
    name: choice.label,
    threads: choice.threads,
    hashMb: choice.strength === 'full' ? 128 : 64,
  })
}
