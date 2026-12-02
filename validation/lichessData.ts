import { checkmate, cp, mate, type Score } from '../src/core/eval/score'
import type { ParsedGame } from '../src/core/types'
import type { LichessAnalysisEntry, LichessGame } from '../src/sources/lichess'

/**
 * Converts Lichess's exported analysis into White-POV scores, one per ply
 * (entry i = position after ply i+1). Checkmate positions are exported as
 * "mate 0" or omitted; both become a checkmate score.
 */
export function lichessScores(g: LichessGame, game: ParsedGame): Score[] {
  return lichessScoresOrNull(g, game).map((s, i) => s ?? fallback(game, i))
}

/** Score for a ply Lichess didn't export (only ever the final checkmate). */
function fallback(game: ParsedGame, i: number): Score {
  const term = game.positions[i + 1].terminal
  return term?.kind === 'checkmate' ? checkmate(term.winner) : cp(0)
}

/**
 * Like lichessScores, but null where Lichess exported no eval. Lichess's own
 * accuracy skips those plies, so the formula check must too.
 */
export function lichessScoresOrNull(g: LichessGame, game: ParsedGame): (Score | null)[] {
  const entries: LichessAnalysisEntry[] = g.analysis ?? []
  return game.moves.map((m, i) => {
    const e = entries[i]
    if (!e) return null
    if (e.mate === 0) return checkmate(m.color)
    if (e.mate != null) return mate(e.mate)
    return cp(e.eval ?? 0)
  })
}

