/**
 * Runs the same Stockfish WASM build the browser uses, but inside Node, so
 * tests and the validation tool see exactly what users see.
 */
import { createRequire } from 'node:module'
import { UciEngine } from '../src/engine/uciEngine'
import type { Engine, UciTransport } from '../src/engine/types'

const require = createRequire(import.meta.url)

type Flavor = 'lite-single' | 'single'

interface NodeStockfish {
  processCommand(cmd: string): void
  terminate(): void
  listener?: (line: string) => void
}

class NodeTransport implements UciTransport {
  private engine: NodeStockfish
  private listeners: ((line: string) => void)[] = []
  private errorListeners: ((message: string) => void)[] = []
  private pending: string[] = []
  private started = false

  constructor(flavor: Flavor) {
    const init = require('stockfish') as (flavor: string, onMessage: (line: string) => void) => NodeStockfish
    this.engine = init(flavor, (line) => {
      for (const fn of this.listeners) fn(line)
    })
  }

  send(command: string): void {
    // processCommand can run synchronously; defer so listeners attach first.
    this.pending.push(command)
    if (!this.started) {
      this.started = true
      queueMicrotask(() => this.flush())
    } else {
      this.flush()
    }
  }

  private flush(): void {
    try {
      while (this.pending.length) this.engine.processCommand(this.pending.shift()!)
    } catch (err) {
      this.pending = []
      const message = `Stockfish crashed: ${(err as Error)?.message ?? String(err)}`
      for (const fn of this.errorListeners) fn(message)
    }
  }

  onLine(listener: (line: string) => void): void {
    this.listeners.push(listener)
  }

  onError(listener: (message: string) => void): void {
    this.errorListeners.push(listener)
  }

  terminate(): void {
    this.engine.terminate()
  }
}

export function createNodeEngine(flavor: Flavor = 'lite-single', hashMb = 64): Engine {
  return new UciEngine(new NodeTransport(flavor), {
    name: `Stockfish 19 ${flavor === 'lite-single' ? 'Lite' : 'Full'} (Node, 1 thread)`,
    threads: 1,
    hashMb,
  })
}
