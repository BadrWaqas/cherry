import type { Engine } from './types'

/** One unit of work for the engine pool (here: analysing one position). */
export interface PoolTask<T> {
  id: number
  run(engine: Engine, signal: AbortSignal): Promise<T>
}

export interface PoolOptions<T> {
  signal?: AbortSignal
  /** Called once per task, as soon as its first result arrives. */
  onResult?: (id: number, value: T) => void
  /**
   * When nothing is left in the queue, idle engines also start tasks that are
   * still running on another engine, and the first answer wins. This covers an
   * engine that landed on a slow core (phones mix fast and slow cores). Only
   * safe for tasks whose result doesn't depend on which engine runs them.
   */
  hedge?: boolean
}

interface Running<T> {
  task: PoolTask<T>
  controllers: AbortController[]
  started: number
}

/**
 * Shares tasks between a pool of engines, one task per engine at a time, in
 * queue order. The queue can be reordered while it runs (`prioritize`), e.g.
 * to analyse the move the user is looking at next.
 */
export class PoolRun<T> {
  readonly done: Promise<Map<number, T>>
  private pending: PoolTask<T>[]
  private running = new Map<number, Running<T>>()
  private results = new Map<number, T>()
  private failure: { error: unknown } | null = null
  private readonly engines: Engine[]
  private readonly opts: PoolOptions<T>

  constructor(engines: Engine[], tasks: PoolTask<T>[], opts: PoolOptions<T> = {}) {
    this.engines = engines
    this.opts = opts
    this.pending = [...tasks]
    this.done = this.start()
  }

  /** Moves these tasks (if not started yet) to the front of the queue, in this order. */
  prioritize(ids: readonly number[]): void {
    const wanted = new Set(ids)
    const byId = new Map(this.pending.map((t) => [t.id, t]))
    const front = ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []))
    this.pending = [...new Set([...front, ...this.pending.filter((t) => !wanted.has(t.id))])]
  }

  private async start(): Promise<Map<number, T>> {
    if (this.engines.length === 0) throw new Error('The engine pool is empty')
    const outer = this.opts.signal
    const abortAll = () => {
      for (const r of this.running.values()) r.controllers.forEach((c) => c.abort())
    }
    outer?.addEventListener('abort', abortAll, { once: true })
    try {
      await Promise.all(this.engines.map((e) => this.worker(e)))
    } finally {
      outer?.removeEventListener('abort', abortAll)
    }
    if (this.failure) throw this.failure.error
    if (outer?.aborted) throw abortError()
    return this.results
  }

  private take(): Running<T> | null {
    const task = this.pending.shift()
    if (task) {
      const entry: Running<T> = { task, controllers: [], started: now() }
      this.running.set(task.id, entry)
      return entry
    }
    if (!this.opts.hedge) return null
    // Help with the task that has been running longest on its own.
    let pick: Running<T> | null = null
    for (const r of this.running.values()) {
      if (r.controllers.length === 1 && (!pick || r.started < pick.started)) pick = r
    }
    return pick
  }

  private async worker(engine: Engine): Promise<void> {
    while (!this.failure && !this.opts.signal?.aborted) {
      const entry = this.take()
      if (!entry) return
      const { id } = entry.task
      const ctrl = new AbortController()
      entry.controllers.push(ctrl)
      try {
        const value = await entry.task.run(engine, ctrl.signal)
        if (this.results.has(id)) continue // another engine answered first
        this.results.set(id, value)
        this.running.delete(id)
        entry.controllers.forEach((c) => c !== ctrl && c.abort())
        this.opts.onResult?.(id, value)
      } catch (error) {
        if (this.results.has(id) || this.opts.signal?.aborted) continue // lost the race, or cancelled
        this.failure ??= { error }
        for (const r of this.running.values()) r.controllers.forEach((c) => c.abort())
        return
      }
    }
  }
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function abortError(): Error {
  const err = new Error('Analysis cancelled')
  err.name = 'AbortError'
  return err
}
