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
  /** Lines per position; 2 lets the classifier spot "only moves". */
  multiPv?: number
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
}

/**
 * Runs the engine on every position of a game. Terminal positions (checkmate,
 * stalemate, draws by rule) are scored by the rules instead of the engine.
 * The full move history is sent each time so the engine knows about
 * repetitions, castling rights and en passant exactly as in the game.
 */
export async function analyzeGame(game: ParsedGame, engine: Engine, opts: AnalyzeOptions): Promise<PositionEval[]> {
  const multiPv = opts.multiPv ?? 2
  const total = game.positions.length
  const evals: PositionEval[] = []
  await engine.init()
  await engine.newGame()
  opts.onProgress?.(0, total)

  for (const pos of game.positions) {
    if (opts.signal?.aborted) throw abortError()
    if (pos.terminal) {
      evals.push({ index: pos.index, score: fromTerminal(pos.terminal), lines: [], bestMove: null, depth: 0 })
    } else {
      const result = await engine.analyse(
        {
          startFen: game.startFen,
          moves: game.moves.slice(0, pos.index).map((m) => m.uci),
          depth: opts.depth,
          multiPv,
        },
        opts.signal,
      )
      const lines = result.lines.map((l) => ({ score: fromEngineScore(l.score, pos.sideToMove), pv: l.pv }))
      if (lines.length === 0) throw new Error(`Engine returned no evaluation for position ${pos.index} (${pos.fen})`)
      evals.push({
        index: pos.index,
        score: lines[0].score,
        lines,
        bestMove: result.bestMove ?? lines[0].pv[0] ?? null,
        depth: result.depth,
      })
    }
    opts.onProgress?.(evals.length, total)
  }
  return evals
}

function abortError(): Error {
  const err = new Error('Analysis cancelled')
  err.name = 'AbortError'
  return err
}
