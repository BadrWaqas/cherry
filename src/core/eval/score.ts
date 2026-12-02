import type { Color, Terminal } from '../types'

/**
 * An evaluation, always from White's point of view.
 *
 * - `cp`: centipawns (+ = White better).
 * - `mate`: forced mate in `moves` moves; positive = White mates, negative =
 *   Black mates. Never 0.
 * - `checkmate`: the position is already checkmate (game over).
 *
 * Terminal draws (stalemate etc.) are represented as `{ kind: 'cp', cp: 0 }`.
 */
export type Score =
  | { kind: 'cp'; cp: number }
  | { kind: 'mate'; moves: number }
  | { kind: 'checkmate'; winner: Color }

/** Lichess caps centipawns at ±1000 for win% / accuracy (Eval.Cp.CEILING). */
export const CP_CEILING = 1000

export const cp = (value: number): Score => ({ kind: 'cp', cp: value })
export const mate = (moves: number): Score => {
  if (moves === 0) throw new Error('mate(0) is ambiguous; use checkmate(winner)')
  return { kind: 'mate', moves }
}
export const checkmate = (winner: Color): Score => ({ kind: 'checkmate', winner })

/**
 * Converts a UCI engine score (always relative to the side to move) into a
 * White-POV Score. "mate 0" means the side to move is checkmated.
 */
export function fromEngineScore(
  engine: { cp: number } | { mate: number },
  sideToMove: Color,
): Score {
  const sign = sideToMove === 'w' ? 1 : -1
  if ('cp' in engine) return cp(engine.cp * sign)
  if (engine.mate === 0) return checkmate(sideToMove === 'w' ? 'b' : 'w')
  return mate(engine.mate * sign)
}

/** Score for a position that ended the game by rule. */
export function fromTerminal(t: Terminal): Score {
  return t.kind === 'checkmate' ? checkmate(t.winner) : cp(0)
}

/**
 * Centipawns capped at ±1000, with any mate (or checkmate) mapped to the cap.
 * This matches Lichess's `forceAsCp` followed by `ceiled`, which is what its
 * accuracy computation uses.
 */
export function cappedCp(score: Score): number {
  switch (score.kind) {
    case 'cp':
      return Math.max(-CP_CEILING, Math.min(CP_CEILING, score.cp))
    case 'mate':
      return score.moves > 0 ? CP_CEILING : -CP_CEILING
    case 'checkmate':
      return score.winner === 'w' ? CP_CEILING : -CP_CEILING
  }
}

export function isMateScore(score: Score): boolean {
  return score.kind !== 'cp'
}

/** Score from `color`'s point of view in centipawns (uncapped; mates → null). */
export function cpFor(score: Score, color: Color): number | null {
  if (score.kind !== 'cp') return null
  return color === 'w' ? score.cp : -score.cp
}

export function formatScore(score: Score): string {
  switch (score.kind) {
    case 'cp': {
      const pawns = score.cp / 100
      return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`
    }
    case 'mate':
      return `${score.moves > 0 ? '+' : '-'}M${Math.abs(score.moves)}`
    case 'checkmate':
      return score.winner === 'w' ? '1-0' : '0-1'
  }
}
