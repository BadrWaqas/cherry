/**
 * Runs the same Stockfish WASM build the browser uses, but in Node, so tests
 * and the validation tool see exactly what users see.
 *
 * Each engine is its own child process (the npm wrapper can't host two
 * engines in one process), which also lets a pool of engines run in parallel.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRequire } from 'node:module'
import { UciEngine } from '../src/engine/uciEngine'
import type { Engine, UciTransport } from '../src/engine/types'

const require = createRequire(import.meta.url)

type Flavor = 'lite-single' | 'single'

class ChildProcessTransport implements UciTransport {
  private child: ChildProcessWithoutNullStreams
  private buffer = ''
  private lineListeners: ((line: string) => void)[] = []
  private errorListeners: ((message: string) => void)[] = []
  private exited = false

  constructor(flavor: Flavor) {
    const { findEngine } = require('stockfish') as { findEngine: (flavor: string) => string }
    this.child = spawn(process.execPath, [findEngine(flavor)], { stdio: 'pipe' })
    this.child.stdout.setEncoding('utf8')
    this.child.stdout.on('data', (chunk: string) => {
      this.buffer += chunk
      let nl: number
      while ((nl = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, nl).trim()
        this.buffer = this.buffer.slice(nl + 1)
        if (line) for (const fn of this.lineListeners) fn(line)
      }
    })
    const fail = (message: string) => {
      if (this.exited) return
      this.exited = true
      for (const fn of this.errorListeners) fn(message)
    }
    this.child.on('exit', (code) => fail(`Stockfish exited (code ${code})`))
    this.child.on('error', (err) => fail(`Stockfish failed to start: ${err.message}`))
  }

  send(command: string): void {
    if (!this.exited) this.child.stdin.write(command + '\n')
  }
  onLine(listener: (line: string) => void): void {
    this.lineListeners.push(listener)
  }
  onError(listener: (message: string) => void): void {
    this.errorListeners.push(listener)
  }
  terminate(): void {
    this.exited = true
    this.child.kill()
  }
}

export function createNodeEngine(flavor: Flavor = 'lite-single', hashMb = 32): Engine {
  return new UciEngine(new ChildProcessTransport(flavor), {
    name: `Stockfish 19 ${flavor === 'lite-single' ? 'Lite' : 'Full'} (Node)`,
    hashMb,
  })
}

export function createNodeEnginePool(size: number, flavor: Flavor = 'lite-single'): Engine[] {
  return Array.from({ length: size }, () => createNodeEngine(flavor))
}
