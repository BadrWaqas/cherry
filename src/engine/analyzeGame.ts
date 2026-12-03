import { Chess } from 'chess.js'
import { needsSecondBest } from '../core/classify/classify'
import { fromEngineScore, fromTerminal, type Score } from '../core/eval/score'
import type { ParsedGame } from '../core/types'
import { abortError, PoolRun } from './pool'
import type { AnalyseRequest, Engine } from './types'

export interface AnalysedLine {
  /** White-POV score of this line. */
  score: Score
  /** UCI moves; pv[0] is the candidate move. */
  pv: string[]
}

/** Engine verdict for one position of the game. */
export interface PositionEval {
  index: number
  /** White-POV evaluation of the position (line 1, or the rule result if terminal). */
  score: Score
  /** Best line first, then (if searched) the best of the other moves. Empty for terminal positions. */
  lines: AnalysedLine[]
  bestMove: string | null
  depth: number
}

/**
 * How the second-best move is found. The classifier only needs it for "Great"
 * (and Brilliant's "already winning" check):
 * - 'targeted': one line, then, only where the classifier will look at it, a
 *   search of all the other legal moves. Cherry's final analysis: about a third
 *   less engine time than two lines everywhere, and no measure worse beyond
 *   noise in validation (validation/REPORT.md).
 * - 'multipv': two lines everywhere (MultiPV 2). The final analysis until
 *   2026-12; kept as the reference it was validated against.
 * - 'none': one line only (the quick first pass).
 */
export type SecondLine = 'targeted' | 'multipv' | 'none'

/** Depth of the quick first pass (one line): about 1–2 s for a whole game on a mid-range phone. */
export const QUICK_DEPTH = 12

export interface AnalyzeOptions {
  depth: number
  /** If set, search a fixed number of nodes per position instead of `depth`. */
  nodes?: number
  /** Default 'multipv'. */
  secondLine?: SecondLine
  /** Positions to analyse first (indices); the rest follow in game order. */
  order?: readonly number[]
  /** Let idle engines duplicate the last positions still running (see PoolOptions.hedge). */
  hedge?: boolean
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  /** Called with each position as soon as it is analysed. */
  onPosition?: (evaluation: PositionEval) => void
}

export interface AnalysisRun {
  done: Promise<PositionEval[]>
  /** Analyse these positions next (if not started yet). */
  prioritize(indices: readonly number[]): void
}

/**
 * Analyses one position. Terminal positions (checkmate, stalemate, draws by
 * rule) are scored by the rules instead of the engine.
 *
 * - The full move history is sent, so the engine knows about repetitions,
 *   castling rights and en passant exactly as in the game.
 * - The hash is cleared first. Leftover entries from earlier positions made
 *   some searches many times slower (one test game went from 177 s to 45 s),
 *   and a fresh search makes every eval reproducible, whichever engine runs it.
 * - The second-best search (if any) runs straight after on the same engine,
 *   reusing that hash, so it is reproducible too.
 */
export async function analysePosition(
  game: ParsedGame,
  index: number,
  engine: Engine,
  opts: Pick<AnalyzeOptions, 'depth' | 'nodes' | 'secondLine'> & { signal?: AbortSignal },
): Promise<PositionEval> {
  const pos = game.positions[index]
  if (pos.terminal) {
    return { index, score: fromTerminal(pos.terminal), lines: [], bestMove: null, depth: 0 }
  }
  const secondLine = opts.secondLine ?? 'multipv'
  if (opts.signal?.aborted) throw abortError()
  await engine.newGame()
  const base: Omit<AnalyseRequest, 'multiPv'> = {
    startFen: game.startFen,
    moves: game.moves.slice(0, index).map((m) => m.uci),
    depth: opts.depth,
    nodes: opts.nodes,
  }
  const result = await engine.analyse({ ...base, multiPv: secondLine === 'multipv' ? 2 : 1 }, opts.signal)
  const lines = result.lines.map((l) => ({ score: fromEngineScore(l.score, pos.sideToMove), pv: l.pv }))
  if (lines.length === 0) throw new Error(`Engine returned no evaluation for position ${index} (${pos.fen})`)
  const bestMove = result.bestMove ?? lines[0].pv[0] ?? null

  const played = game.moves[index]
  if (secondLine === 'targeted' && bestMove && played && needsSecondBest(played, lines[0].score, bestMove)) {
    const others = legalMoves(pos.fen).filter((m) => m !== bestMove)
    if (others.length > 0) {
      const second = await engine.analyse({ ...base, multiPv: 1, searchMoves: others }, opts.signal)
      const line = second.lines[0]
      if (line) lines.push({ score: fromEngineScore(line.score, pos.sideToMove), pv: line.pv })
    }
  }
  return { index, score: lines[0].score, lines, bestMove, depth: result.depth }
}

function legalMoves(fen: string): string[] {
  return new Chess(fen).moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))
}

/**
 * Starts analysing every position of a game on a pool of single-threaded
 * engines. Positions are shared out between the engines and analysed in
 * parallel. That is much faster than one multi-threaded engine at a fixed
 * depth (Lazy SMP searches far more nodes to reach the same depth), and the
 * results are identical whatever the pool size or order.
 */
export function startAnalysis(game: ParsedGame, engines: Engine | Engine[], opts: AnalyzeOptions): AnalysisRun {
  const pool = Array.isArray(engines) ? engines : [engines]
  const total = game.positions.length
  let run: PoolRun<PositionEval> | null = null
  let queued: readonly number[] = []

  const done = (async () => {
    if (pool.length === 0) throw new Error('analyzeGame needs at least one engine')
    await Promise.all(pool.map((e) => e.init()))
    if (opts.signal?.aborted) throw abortError()
    opts.onProgress?.(0, total)
    let count = 0
    const first = [...new Set([...queued, ...(opts.order ?? [])].filter((i) => i >= 0 && i < total))]
    const order = [...first, ...game.positions.map((_, i) => i).filter((i) => !first.includes(i))]
    run = new PoolRun(
      pool,
      order.map((index) => ({
        id: index,
        run: (engine, signal) => analysePosition(game, index, engine, { ...opts, signal }),
      })),
      {
        signal: opts.signal,
        hedge: opts.hedge,
        onResult: (_id, evaluation) => {
          opts.onPosition?.(evaluation)
          opts.onProgress?.(++count, total)
        },
      },
    )
    const results = await run.done
    return game.positions.map((_, i) => results.get(i)!)
  })()

  return {
    done,
    prioritize: (indices) => {
      if (run) run.prioritize(indices)
      else queued = indices
    },
  }
}

/** Analyses every position of a game; see startAnalysis. */
export function analyzeGame(game: ParsedGame, engines: Engine | Engine[], opts: AnalyzeOptions): Promise<PositionEval[]> {
  return startAnalysis(game, engines, opts).done
}
