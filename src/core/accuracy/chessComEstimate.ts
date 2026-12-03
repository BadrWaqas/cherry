/**
 * "Chess.com-style estimate": an approximation of the accuracy Chess.com
 * would show, for players who want a familiar number. Chess.com's formula is
 * private; this is a regression fitted on reviewed Chess.com games (see
 * validation/fitChessCom.ts and validation/REPORT.md). Lichess's accuracy
 * stays Cherry's main number.
 *
 * The coefficients and the rating ranges where the estimate is trustworthy
 * live in src/config/chessComEstimate.json, written by the fitting script.
 */
import defaultConfig from '../../config/chessComEstimate.json'

export interface EstimateModel {
  id: string
  description: string
  /** Feature vector; the fitted coefficients multiply these. */
  features: (x: { mean: number; rating: number }) => number[]
}

// Centred and scaled so the fit is numerically stable.
const M = (mean: number) => (mean - 80) / 10
const R = (rating: number) => (rating - 1500) / 1000

/** Candidate models. The fitting script compares them all and records the winner in the config. */
export const ESTIMATE_MODELS: EstimateModel[] = [
  { id: 'mean', description: 'a + b·mean', features: ({ mean }) => [1, M(mean)] },
  { id: 'mean+rating', description: 'a + b·mean + c·rating', features: ({ mean, rating }) => [1, M(mean), R(rating)] },
  { id: 'mean+mean²', description: 'a + b·mean + c·mean²', features: ({ mean }) => [1, M(mean), M(mean) ** 2] },
  {
    id: 'mean+mean²+rating',
    description: 'a + b·mean + c·mean² + d·rating',
    features: ({ mean, rating }) => [1, M(mean), M(mean) ** 2, R(rating)],
  },
  {
    id: 'mean+mean²+rating+mean·rating',
    description: 'a + b·mean + c·mean² + d·rating + e·mean·rating',
    features: ({ mean, rating }) => [1, M(mean), M(mean) ** 2, R(rating), M(mean) * R(rating)],
  },
]

export interface EstimateConfig {
  model: string
  coefficients: number[]
  /** Players with fewer moves get no estimate: their error was worse beyond noise (validation/minMovesCheck.ts). */
  minMoves: number
  validRatingRanges: number[][]
  calibratedWith: { engine: string; depth: number; multiPv: number; secondLine?: string }
  crossValidatedMae: number | null
  /** Cross-validated absolute error that 80% / 90% of player results fall within. */
  crossValidatedErrorRange?: { p80: number; p90: number } | null
  /** What the app quotes: 80% / 90% of all out-of-sample errors (cross-validated plus held-out games) for players shown an estimate. */
  errorRange?: { p80: number; p90: number; players: number; heldOutPlayers: number } | null
  fittedOn: { games: number; players: number; date: string }
}

export interface EstimateInput {
  /** Plain average of the player's per-move accuracies (GameReview.meanMoveAccuracy). */
  meanMoveAccuracy: number | null
  /** How many moves the player made. */
  moves: number
  /** The player's rating, if known. */
  rating: number | null
  /** Only Chess.com ratings are on the scale the estimate was fitted on. */
  ratingIsChessCom: boolean
  /** Engine settings the game was analysed with. */
  engine: { strength: string; depth: number }
}

export type EstimateResult =
  | { ok: true; value: number; typicalError: number | null }
  | { ok: false; reason: 'not-fitted' | 'no-rating' | 'rating-out-of-range' | 'too-few-moves' | 'other-engine-settings' }

export function chessComEstimate(input: EstimateInput, config: EstimateConfig = defaultConfig as EstimateConfig): EstimateResult {
  const model = ESTIMATE_MODELS.find((m) => m.id === config.model)
  if (!model || config.coefficients.length === 0 || config.validRatingRanges.length === 0) return { ok: false, reason: 'not-fitted' }
  const cal = config.calibratedWith
  if (input.engine.strength !== cal.engine || input.engine.depth !== cal.depth) return { ok: false, reason: 'other-engine-settings' }
  if (input.rating == null || !input.ratingIsChessCom) return { ok: false, reason: 'no-rating' }
  const rating = input.rating
  if (!config.validRatingRanges.some(([lo, hi]) => rating >= lo && rating < hi)) return { ok: false, reason: 'rating-out-of-range' }
  // Checked last, so 'too-few-moves' means the estimate would otherwise be shown (the UI says the game was too short).
  if (input.meanMoveAccuracy == null || input.moves < config.minMoves) return { ok: false, reason: 'too-few-moves' }

  const x = model.features({ mean: input.meanMoveAccuracy, rating })
  const raw = x.reduce((t, v, i) => t + v * (config.coefficients[i] ?? 0), 0)
  return { ok: true, value: Math.max(0, Math.min(100, raw)), typicalError: config.crossValidatedMae }
}
