import type { Color } from '../types'
import { cappedCp, type Score } from './score'

/**
 * Lichess's centipawn → winning-chances curve, in [-1, +1].
 * Source: lichess-org/scalachess `WinPercent.winningChances`
 * (multiplier from https://github.com/lichess-org/lila/pull/11148).
 * Not capped: Lichess's move judgments call this with raw centipawns.
 */
export function winningChances(cp: number): number {
  const MULTIPLIER = -0.00368208
  const wc = 2 / (1 + Math.exp(MULTIPLIER * cp)) - 1
  return Math.max(-1, Math.min(1, wc))
}

/**
 * Win% for White in [0, 100], as Lichess computes it for accuracy:
 * centipawns are capped at ±1000 and any mate counts as ±1000 (≈ 97.5%).
 */
export function winPercent(score: Score): number {
  return 50 + 50 * winningChances(cappedCp(score))
}

/** Converts a White win% to the given side's point of view. */
export function winPercentFor(whiteWinPercent: number, color: Color): number {
  return color === 'w' ? whiteWinPercent : 100 - whiteWinPercent
}
