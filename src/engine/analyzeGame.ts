import { fromEngineScore, fromTerminal, type Score } from '../core/eval/score'
import type { ParsedGame } from '../core/types'
import type { Engine } from './types'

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
  /** Best-first candidate lines (empty for terminal positions). */
  lines: AnalysedLine[]
  bestMove: string | null
  depth: number
}

export interface AnalyzeOptions {
  depth: number
  /** If set, search a fixed number of nodes per position instead of `depth`. */
  nodes?: number
  /** Lines per position; 2 lets the classifier spot "only moves". */
  multiPv?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/**
 * Runs the engine on every position of a game. Terminal positions (checkmate,
 * stalemate, draws by rule) are scored by the rules instead of the engine.
 *
 * Several single-threaded engines can be passed: positions are shared out
 * between them and analysed in parallel. This is much faster than one
 * multi-threaded engine at a fixed depth (Lazy SMP searches far more nodes to
 * reach the same depth) and gives identical results whatever the pool size.
 *
 * Each position is analysed independently:
 * - the full move history is sent, so the engine knows about repetitions,
 *   castling rights and en passant exactly as in the game;
 * - the hash is cleared first. Leftover entries from earlier positions made
 *   some searches many times slower (one test game went from 177 s to 45 s),
 *   and a fresh search makes every eval reproducible.
 */
export async function analyzeGame(
  game: ParsedGame,
  engines: Engine | Engine[],
  opts: AnalyzeOptions,
): Promise<PositionEval[]> {
  const pool = Array.isArray(engines) ? engines : [engines]
  if (pool.length === 0) throw new Error('analyzeGame needs at least one engine')
  const multiPv = opts.multiPv ?? 2
  const total = game.positions.length
  const results: (PositionEval | undefined)[] = new Array(total)
  let done = 0
  let next = 0

  await Promise.all(pool.map((e) => e.init()))
  opts.onProgress?.(0, total)

  const analysePosition = async (engine: Engine, index: number): Promise<PositionEval> => {
    const pos = game.positions[index]
    if (pos.terminal) {
      return { index, score: fromTerminal(pos.terminal), lines: [], bestMove: null, depth: 0 }
    }
    await engine.newGame()
    const result = await engine.analyse(
      {
        startFen: game.startFen,
        moves: game.moves.slice(0, index).map((m) => m.uci),
        depth: opts.depth,
        nodes: opts.nodes,
        multiPv,
      },
      opts.signal,
    )
    const lines = result.lines.map((l) => ({ score: fromEngineScore(l.score, pos.sideToMove), pv: l.pv }))
    if (lines.length === 0) throw new Error(`Engine returned no evaluation for position ${index} (${pos.fen})`)
    return { index, score: lines[0].score, lines, bestMove: result.bestMove ?? lines[0].pv[0] ?? null, depth: result.depth }
  }

  let failed = false
  const worker = async (engine: Engine) => {
    try {
      while (next < total && !failed) {
        if (opts.signal?.aborted) throw abortError()
        const index = next++
        results[index] = await analysePosition(engine, index)
        opts.onProgress?.(++done, total)
      }
    } catch (err) {
      failed = true // stop the other engines picking up new positions
      throw err
    }
  }

  await Promise.all(pool.map(worker))
  if (opts.signal?.aborted) throw abortError()
  return results as PositionEval[]
}

function abortError(): Error {
  const err = new Error('Analysis cancelled')
  err.name = 'AbortError'
  return err
}
