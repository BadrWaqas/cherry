import { LineCollector, parseBestMove, parseInfo } from './uci'
import type { AnalyseRequest, Engine, EngineResult, UciTransport } from './types'

export interface UciEngineOptions {
  name: string
  threads?: number
  hashMb?: number
  /** Give up if the engine hasn't answered "uci" by then (e.g. it failed to load). */
  initTimeoutMs?: number
}

/**
 * Engine implementation over any UCI transport. Commands are serialised: one
 * search runs at a time, and later calls wait their turn.
 */
export class UciEngine implements Engine {
  readonly name: string
  private listeners = new Set<(line: string) => void>()
  private queue: Promise<unknown> = Promise.resolve()
  private ready: Promise<void> | null = null
  private disposed = false
  private failure: Error | null = null
  private waiters = new Set<(err: Error) => void>()

  private readonly transport: UciTransport
  private readonly options: UciEngineOptions

  constructor(transport: UciTransport, options: UciEngineOptions) {
    this.transport = transport
    this.options = options
    this.name = options.name
    transport.onLine((raw) => {
      // Some builds deliver several lines in one message.
      for (const line of String(raw).split('\n')) {
        const l = line.trim()
        if (l) for (const fn of this.listeners) fn(l)
      }
    })
    transport.onError?.((message) => this.fail(new Error(message)))
  }

  /** Marks the engine as dead and rejects everything waiting on it. */
  private fail(err: Error): void {
    if (this.failure) return
    this.failure = err
    for (const reject of this.waiters) reject(err)
    this.waiters.clear()
    this.listeners.clear()
  }

  init(): Promise<void> {
    this.ready ??= this.run(async () => {
      const timeout = this.options.initTimeoutMs
      const timer = timeout
        ? setTimeout(() => this.fail(new Error('The engine didn’t start in time. Try again, or switch to the Lite engine.')), timeout)
        : null
      try {
        await this.sendAndWait('uci', (l) => l === 'uciok')
      } finally {
        if (timer) clearTimeout(timer)
      }
      if (this.options.threads && this.options.threads > 1) {
        this.transport.send(`setoption name Threads value ${this.options.threads}`)
      }
      this.transport.send(`setoption name Hash value ${this.options.hashMb ?? 64}`)
      await this.isReady()
    })
    return this.ready
  }

  newGame(): Promise<void> {
    return this.run(async () => {
      this.transport.send('ucinewgame')
      await this.isReady()
    })
  }

  async analyse(req: AnalyseRequest, signal?: AbortSignal): Promise<EngineResult> {
    await this.init()
    return this.run(async () => {
      if (signal?.aborted) throw abortError()
      this.transport.send(`setoption name MultiPV value ${req.multiPv}`)
      await this.isReady()

      const collector = new LineCollector()
      const position =
        `position fen ${req.startFen}` + (req.moves.length ? ` moves ${req.moves.join(' ')}` : '')
      this.transport.send(position)

      const onAbort = () => this.transport.send('stop')
      signal?.addEventListener('abort', onAbort, { once: true })
      try {
        let bestMove: string | null = null
        const limit = req.nodes ? `go nodes ${req.nodes}` : `go depth ${req.depth}`
        const go = req.searchMoves?.length ? `${limit} searchmoves ${req.searchMoves.join(' ')}` : limit
        await this.sendAndWait(go, (line) => {
          const info = parseInfo(line)
          if (info) collector.push(info)
          const bm = parseBestMove(line)
          if (bm !== undefined) {
            bestMove = bm
            return true
          }
          return false
        })
        if (signal?.aborted) throw abortError()
        const lines = collector.result()
        return { lines, bestMove, depth: lines[0]?.depth ?? 0 }
      } finally {
        signal?.removeEventListener('abort', onAbort)
      }
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    try {
      this.transport.send('quit')
    } catch {
      /* already gone */
    }
    this.transport.terminate()
    this.listeners.clear()
  }

  private isReady(): Promise<void> {
    return this.sendAndWait('isready', (l) => l === 'readyok')
  }

  private sendAndWait(command: string, done: (line: string) => boolean): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.failure) return reject(this.failure)
      if (this.disposed) return reject(new Error('Engine was disposed'))
      const listener = (line: string) => {
        if (done(line)) {
          this.listeners.delete(listener)
          this.waiters.delete(reject)
          resolve()
        }
      }
      this.listeners.add(listener)
      this.waiters.add(reject)
      try {
        this.transport.send(command)
      } catch (err) {
        this.fail(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => undefined)
    return next
  }
}

function abortError(): Error {
  const err = new Error('Analysis cancelled')
  err.name = 'AbortError'
  return err
}
