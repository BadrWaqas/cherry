/**
 * Accuracy, implemented exactly as Lichess does it.
 * Source: lichess-org/lila `modules/analyse/src/main/AccuracyPercent.scala`
 * and lichess-org/scalalib `Maths.scala`.
 */
import type { Color } from '../types'
import { winningChances } from '../eval/winPercent'
import { CP_CEILING } from '../eval/score'

/**
 * Accuracy of a single move from the mover's win% before and after it.
 * 100 when the move doesn't lose anything; drops exponentially with win% lost.
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100
  const winDiff = winBefore - winAfter
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * winDiff) - 3.166924740191411
  return clamp(raw + 1, 0, 100) // +1 "uncertainty bonus (due to imperfect analysis)"
}

/**
 * Plain average of a player's per-move accuracies (null for no moves).
 * Unlike Lichess's game accuracy, one very bad move only moves it a little;
 * Chess.com's accuracy tracks this closely, so the Chess.com-style estimate
 * is built on it.
 */
export function meanMoveAccuracy(accuracies: readonly number[]): number | null {
  if (accuracies.length === 0) return null
  return accuracies.reduce((a, b) => a + b, 0) / accuracies.length
}

export interface GameAccuracy {
  white: number | null
  black: number | null
}

/**
 * Game accuracy per player: the mean of a volatility-weighted mean and the
 * harmonic mean of that player's move accuracies.
 *
 * @param whiteCps White-POV centipawns for every position, starting with the
 *   initial position (length = moves + 1). Mates must already be mapped to
 *   ±1000 (see cappedCp). `null` marks a missing evaluation.
 * @param startColor the side to move in the initial position.
 */
export function gameAccuracy(whiteCps: readonly (number | null)[], startColor: Color): GameAccuracy {
  const wins = whiteCps.map((c) => (c == null ? null : winPercentOfCp(c)))
  const n = wins.length
  const windowSize = clamp(Math.trunc((n - 1) / 10), 2, 8)

  // Lichess pads the start with copies of the first window so that every move
  // gets a weight, then slides a window across the whole game.
  const windows: (number | null)[][] = []
  const first = wins.slice(0, windowSize)
  for (let i = 0; i < Math.min(windowSize, n) - 2; i++) windows.push(first)
  windows.push(...sliding(wins, windowSize))

  const weights = windows.map((w) => {
    if (w.some((x) => x == null)) return null
    return clamp(standardDeviation(w as number[]), 0.5, 12)
  })

  const perColor: Record<Color, { acc: number; weight: number }[]> = { w: [], b: [] }
  for (let i = 0; i + 1 < n && i < weights.length; i++) {
    const prev = wins[i]
    const next = wins[i + 1]
    const weight = weights[i]
    const color: Color = (i % 2 === 0) === (startColor === 'w') ? 'w' : 'b'
    if (prev == null || next == null || weight == null) continue
    const acc = color === 'w' ? moveAccuracy(prev, next) : moveAccuracy(100 - prev, 100 - next)
    perColor[color].push({ acc, weight })
  }

  const colorAccuracy = (c: Color): number | null => {
    const list = perColor[c]
    if (list.length === 0) return null
    const weighted = weightedMean(list.map((x) => [x.acc, x.weight]))
    if (weighted == null) return null
    const harmonic = harmonicMean(list.map((x) => x.acc))
    return (weighted + harmonic) / 2
  }

  return { white: colorAccuracy('w'), black: colorAccuracy('b') }
}

function winPercentOfCp(c: number): number {
  return 50 + 50 * winningChances(clamp(c, -CP_CEILING, CP_CEILING))
}

/** Scala's List.sliding: a list shorter than the window yields one window with everything. */
function sliding<T>(xs: readonly T[], size: number): T[][] {
  if (xs.length === 0) return []
  if (xs.length <= size) return [xs.slice()]
  const out: T[][] = []
  for (let i = 0; i + size <= xs.length; i++) out.push(xs.slice(i, i + size))
  return out
}

/** Population standard deviation (scalalib Maths.standardDeviation). */
export function standardDeviation(xs: readonly number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  return Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length)
}

/** Harmonic mean with each value floored at 1 (scalalib Maths.harmonicMean). */
export function harmonicMean(xs: readonly number[]): number {
  return xs.length / xs.reduce((acc, v) => acc + 1 / Math.max(1, v), 0)
}

export function weightedMean(pairs: readonly (readonly [number, number])[]): number | null {
  let sum = 0
  let totalWeight = 0
  for (const [v, w] of pairs) {
    sum += v * w
    totalWeight += w
  }
  return totalWeight === 0 ? null : sum / totalWeight
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x))
}
