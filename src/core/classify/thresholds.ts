/**
 * Every tunable number in the classifier lives here.
 * "Win%" is from the mover's point of view, 0–100.
 */

/** Lichess judgment thresholds on winning chances (−1..+1), i.e. 5 / 10 / 15 win%. */
export const LICHESS_JUDGMENT = {
  inaccuracy: 0.1,
  mistake: 0.2,
  blunder: 0.3,
} as const

/** Lichess mate-judgment centipawn cut-offs (MateAdvice). */
export const LICHESS_MATE_CP = { inaccuracy: 999, mistake: 700 } as const

/** Win% lost for the positive bands (anything ≥ 5 gets a Lichess judgment). */
export const BAND = {
  /** Not the engine's top move, but practically as good. */
  best: 0.5,
  excellent: 2,
  good: 5,
} as const

export const GREAT = {
  /** The second-best move must be at least this much worse (win%). */
  minGapToSecond: 10,
  /** If the second-best move still keeps this much, the position wasn't critical. */
  maxSecondWin: 80,
} as const

export const BRILLIANT = {
  /** Brilliant moves must be within this much of the best move (win%). */
  maxLoss: 2,
  /** Minimum net material given up, in pawns (2 = a minor piece for a pawn, or the exchange). */
  minSacrifice: 2,
  /** The mover must not be worse than this after the sacrifice. */
  minWinAfter: 50,
  /** "Already completely winning" when both the best and second-best lines keep this much. */
  alreadyWinning: 95,
} as const

export const MISS = {
  /** The mover must have had at least this much available to "miss" it. */
  minWinBefore: 60,
} as const
