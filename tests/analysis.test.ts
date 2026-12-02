/**
 * Tests for the faster analysis: the engine pool scheduler, the targeted
 * second-best search, and the rule deciding where that search is needed.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseGame } from '../src/core/chess/pgn'
import { classifyMove, needsSecondBest } from '../src/core/classify/classify'
import { checkmate, cp, mate, type Score } from '../src/core/eval/score'
import type { GameMove } from '../src/core/types'
import { analyzeGame, startAnalysis } from '../src/engine/analyzeGame'
import { PoolRun, type PoolTask } from '../src/engine/pool'
import type { Engine, EngineResult } from '../src/engine/types'
import { createNodeEngine } from '../validation/nodeEngine'

/** Engine stand-in: tasks below decide how long they take on it. */
function fakeEngine(name: string, speed = 1): Engine & { speed: number; ran: number[] } {
  return {
    name,
    speed,
    ran: [],
    init: async () => {},
    newGame: async () => {},
    analyse: async (): Promise<EngineResult> => ({ lines: [], bestMove: null, depth: 0 }),
    dispose: () => {},
  }
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      const e = new Error('aborted')
      e.name = 'AbortError'
      reject(e)
    })
  })

/** A task taking `ms` on a speed-1 engine (longer on slower ones). */
function task(id: number, ms: number): PoolTask<string> {
  return {
    id,
    run: async (engine, signal) => {
      const e = engine as ReturnType<typeof fakeEngine>
      e.ran.push(id)
      await sleep(ms / e.speed, signal)
      return `${id}@${e.name}`
    },
  }
}

describe('engine pool', () => {
  it('runs every task once, in queue order, spread over the engines', async () => {
    const a = fakeEngine('a')
    const b = fakeEngine('b')
    const results = await new PoolRun([a, b], [0, 1, 2, 3, 4].map((i) => task(i, 5))).done
    expect([...results.keys()].sort()).toEqual([0, 1, 2, 3, 4])
    expect([...a.ran, ...b.ran].sort()).toEqual([0, 1, 2, 3, 4])
    expect(a.ran[0]).toBe(0)
    expect(b.ran[0]).toBe(1)
  })

  it('runs prioritised tasks next', async () => {
    const a = fakeEngine('a')
    const run = new PoolRun([a], [0, 1, 2, 3, 4].map((i) => task(i, 5)))
    run.prioritize([4, 2])
    await run.done
    expect(a.ran).toEqual([0, 4, 2, 1, 3]) // task 0 had already started
  })

  it('lets an idle engine take over a task stuck on a slow engine, keeping the first answer', async () => {
    const fast = fakeEngine('fast', 1)
    const slow = fakeEngine('slow', 0.05)
    const seen: string[] = []
    const results = await new PoolRun([fast, slow], [task(0, 5), task(1, 20)], {
      hedge: true,
      onResult: (_id, v) => seen.push(v),
    }).done
    // The slow engine took task 1 (would need 400 ms); the fast one finished task 0, then ran 1 too.
    expect(results.get(1)).toBe('1@fast')
    expect(fast.ran).toEqual([0, 1])
    expect(seen).toEqual(['0@fast', '1@fast']) // reported once each
  })

  it('does not duplicate tasks unless asked', async () => {
    const fast = fakeEngine('fast', 1)
    const slow = fakeEngine('slow', 0.2)
    const results = await new PoolRun([fast, slow], [task(0, 5), task(1, 10)]).done
    expect(results.get(1)).toBe('1@slow')
    expect(fast.ran).toEqual([0])
  })

  it('fails as a whole when a task fails', async () => {
    const bad: PoolTask<string> = { id: 1, run: async () => Promise.reject(new Error('engine crashed')) }
    await expect(new PoolRun([fakeEngine('a'), fakeEngine('b')], [task(0, 50), bad]).done).rejects.toThrow('engine crashed')
  })

  it('stops when cancelled', async () => {
    const ctrl = new AbortController()
    const run = new PoolRun([fakeEngine('a')], [0, 1, 2].map((i) => task(i, 20)), {
      signal: ctrl.signal,
      onResult: () => ctrl.abort(),
    })
    await expect(run.done).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('where the second-best move is needed', () => {
  interface Fixture {
    pgn: string
  }
  const fixtures = JSON.parse(readFileSync(new URL('./fixtures/lichess-analysed.json', import.meta.url), 'utf8')) as Fixture[]
  const sacrifices = [
    '1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5',
    '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf7+',
  ].map((p) => parseGame(p).moves.at(-1)!)
  const moves: GameMove[] = [...fixtures.flatMap((f) => parseGame(f.pgn).moves), ...sacrifices]

  let seed = 7
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const randomScore = (): Score => {
    const r = rand()
    if (r < 0.1) return mate(Math.round(rand() * 10 - 5) || 1)
    if (r < 0.13) return checkmate(rand() < 0.5 ? 'w' : 'b')
    return cp(Math.round((rand() * 2 - 1) * (rand() < 0.3 ? 2000 : 400)))
  }

  it('the classification never depends on the second-best line where it is skipped', () => {
    let skipped = 0
    for (const move of moves) {
      for (let k = 0; k < 2; k++) {
        const before = randomScore()
        const after = randomScore()
        const bestMove = rand() < 0.3 ? move.uci : 'a1a2'
        if (needsSecondBest(move, before, bestMove)) continue
        skipped++
        const base = { move, before, after, bestMove, isBook: false, previous: null }
        const without = classifyMove({ ...base, secondBest: null })
        for (const secondBest of [randomScore(), before, mate(-2)]) {
          const withIt = classifyMove({ ...base, secondBest })
          expect([withIt.classification, withIt.judgment]).toEqual([without.classification, without.judgment])
        }
      }
    }
    expect(skipped).toBeGreaterThan(150)
  }, 60_000)

  it('is needed when the played move is the best move, or for a sacrifice from a crushing position', () => {
    const e4 = parseGame('1. e4').moves[0]
    expect(needsSecondBest(e4, cp(30), 'e2e4')).toBe(true)
    expect(needsSecondBest(e4, cp(30), 'd2d4')).toBe(false)
    expect(needsSecondBest(sacrifices[1], mate(4), 'g1g5')).toBe(true)
    expect(needsSecondBest(sacrifices[1], cp(30), 'g1g5')).toBe(false)
  })
})

describe('targeted second-best search with real Stockfish (Node)', () => {
  const engine = createNodeEngine()
  afterAll(() => engine.dispose())
  const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 *')

  it('adds the best other move only where the played move was the best one', async () => {
    const evals = await analyzeGame(game, engine, { depth: 10, secondLine: 'targeted' })
    evals.forEach((e, i) => {
      const played = game.moves[i]
      const wantsSecond = played != null && e.bestMove === played.uci
      expect(e.lines.length).toBe(wantsSecond ? 2 : 1)
      if (wantsSecond) expect(e.lines[1].pv[0]).not.toBe(e.bestMove)
    })
  }, 60_000)

  it('runs the same one-line main search as the quick pass', async () => {
    const one = await analyzeGame(game, engine, { depth: 10, secondLine: 'none' })
    const targeted = await analyzeGame(game, engine, { depth: 10, secondLine: 'targeted' })
    // The main search is the same single-line search in both modes.
    expect(targeted.map((e) => [e.score, e.bestMove])).toEqual(one.map((e) => [e.score, e.bestMove]))
  }, 60_000)

  it('gives identical two-line results when idle engines duplicate slow positions', async () => {
    const pool = [createNodeEngine(), createNodeEngine(), createNodeEngine()]
    try {
      const single = await analyzeGame(game, engine, { depth: 10 })
      const hedged = await analyzeGame(game, pool, { depth: 10, hedge: true, order: [9, 3] })
      expect(hedged).toEqual(single)
      expect(single.filter((e) => e.lines.length === 2).length).toBeGreaterThan(5)
    } finally {
      pool.forEach((e) => e.dispose())
    }
  }, 120_000)

  it('analyses requested positions first and can be reprioritised while running', async () => {
    const seen: number[] = []
    const run = startAnalysis(game, engine, {
      depth: 6,
      secondLine: 'none',
      order: [9, 8],
      onPosition: (e) => seen.push(e.index),
    })
    run.prioritize([4])
    await run.done
    expect(seen.slice(0, 3)).toEqual([4, 9, 8])
    expect([...seen].sort((a, b) => a - b)).toEqual(game.positions.map((_, i) => i))
  }, 60_000)
})
