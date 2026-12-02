/**
 * Lichess's move judgments (Inaccuracy / Mistake / Blunder), ported from
 * lichess-org/lila `modules/tree/src/main/Advice.scala`.
 *
 * Lichess only judges a move when it differs from the engine's best move.
 * Centipawn judgments use the *uncapped* winning-chances curve.
 */
import type { Color } from '../types'
import type { Score } from '../eval/score'
import { winningChances } from '../eval/winPercent'
import { LICHESS_JUDGMENT, LICHESS_MATE_CP } from './thresholds'
import type { Judgment } from './types'

type PovScore = { kind: 'cp'; cp: number } | { kind: 'mate'; moves: number } | { kind: 'mated' } | { kind: 'mateGiven' }

/** Converts a White-POV score to `color`'s point of view, Lichess-style. */
export function povScore(score: Score, color: Color): PovScore {
  const sign = color === 'w' ? 1 : -1
  switch (score.kind) {
    case 'cp':
      return { kind: 'cp', cp: score.cp * sign }
    case 'mate':
      return { kind: 'mate', moves: score.moves * sign }
    case 'checkmate':
      return score.winner === color ? { kind: 'mateGiven' } : { kind: 'mated' }
  }
}

/**
 * @param before White-POV eval of the position before the move (best play).
 * @param after White-POV eval of the position after the move.
 * @param mover the side that played the move.
 * @param playedIsBest Lichess never judges the engine's own best move.
 */
export function lichessJudgment(before: Score, after: Score, mover: Color, playedIsBest: boolean): Judgment | null {
  if (playedIsBest) return null
  return cpJudgment(before, after, mover) ?? mateJudgment(before, after, mover)
}

function cpJudgment(before: Score, after: Score, mover: Color): Judgment | null {
  if (before.kind !== 'cp' || after.kind !== 'cp') return null
  const delta = winningChances(after.cp) - winningChances(before.cp)
  const loss = mover === 'w' ? -delta : delta
  if (loss >= LICHESS_JUDGMENT.blunder) return 'blunder'
  if (loss >= LICHESS_JUDGMENT.mistake) return 'mistake'
  if (loss >= LICHESS_JUDGMENT.inaccuracy) return 'inaccuracy'
  return null
}

function mateJudgment(before: Score, after: Score, mover: Color): Judgment | null {
  const prev = povScore(before, mover)
  const next = povScore(after, mover)
  const prevCp = prev.kind === 'cp' ? prev.cp : 0
  const nextCp = next.kind === 'cp' ? next.cp : 0

  const mateCreated =
    prev.kind === 'cp' && ((next.kind === 'mate' && next.moves < 0) || next.kind === 'mated')
  const mateLost =
    prev.kind === 'mate' &&
    prev.moves > 0 &&
    (next.kind === 'cp' || (next.kind === 'mate' && next.moves < 0) || next.kind === 'mated')

  if (mateCreated) {
    if (prevCp < -LICHESS_MATE_CP.inaccuracy) return 'inaccuracy'
    if (prevCp < -LICHESS_MATE_CP.mistake) return 'mistake'
    return 'blunder'
  }
  if (mateLost) {
    if (nextCp > LICHESS_MATE_CP.inaccuracy) return 'inaccuracy'
    if (nextCp > LICHESS_MATE_CP.mistake) return 'mistake'
    return 'blunder'
  }
  return null
}
