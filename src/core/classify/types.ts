export const CLASSIFICATIONS = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
] as const

export type Classification = (typeof CLASSIFICATIONS)[number]

/** Lichess's own move judgment (only these three exist on Lichess). */
export type Judgment = 'inaccuracy' | 'mistake' | 'blunder'

export const CLASSIFICATION_LABEL: Record<Classification, string> = {
  brilliant: 'Brilliant',
  great: 'Great',
  best: 'Best',
  excellent: 'Excellent',
  good: 'Good',
  book: 'Book',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  miss: 'Miss',
  blunder: 'Blunder',
}

export const CLASSIFICATION_SYMBOL: Record<Classification, string> = {
  brilliant: '!!',
  great: '!',
  best: '★',
  excellent: '✓',
  good: '✓',
  book: '📖',
  inaccuracy: '?!',
  mistake: '?',
  miss: '✗',
  blunder: '??',
}

/**
 * Structured facts about a move. The UI shows some of these today; later
 * stages (plain-English explanations, local-LLM explanations, "retry the
 * move") are built from them, so they carry more than the classifier needs.
 */
export interface MoveFacts {
  /** Mover-POV win% before (best play) and after the move, uncapped curve. */
  winBefore: number
  winAfter: number
  /** Win% the mover lost compared with the best move (≥ 0). */
  loss: number
  playedIsBest: boolean
  /** Mover-POV win% of the engine's second-best move, if known. */
  secondBestWin: number | null
  /** The mover had a forced mate in N before the move and no longer does. */
  missedMateIn: number | null
  /** After the move the opponent has a forced mate in N. */
  allowsMateIn: number | null
  /** The move delivers checkmate. */
  deliversMate: boolean
  /** Net material given up (pawns) if the opponent accepts, when ≥ 1. */
  sacrifice: { amount: number; square: string } | null
  /** Captured a piece the opponent had just used to capture (a plain recapture). */
  isRecapture: boolean
}
