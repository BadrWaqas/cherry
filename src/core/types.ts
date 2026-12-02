/**
 * Shared domain types for Cherry's analysis core.
 *
 * Everything under src/core is plain TypeScript with no React or DOM
 * dependencies, so the same code runs in the browser and in Node (tests and
 * the validation tool).
 */

export type Color = 'w' | 'b'

export type DrawReason = 'stalemate' | 'insufficient-material' | 'threefold-repetition' | 'fifty-move-rule'

/** Set when the position ends the game by rule (no engine needed). */
export type Terminal =
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'draw'; reason: DrawReason }

export interface GamePosition {
  /** Index into ParsedGame.positions; 0 is the starting position. */
  index: number
  fen: string
  sideToMove: Color
  inCheck: boolean
  terminal: Terminal | null
}

export interface GameMove {
  /** 1-based half-move index within this game (first move played is ply 1). */
  ply: number
  /** Full-move number as printed in the PGN ("12" in "12... Nf6"). */
  moveNumber: number
  color: Color
  san: string
  /** Long algebraic / UCI form, e.g. "e2e4", "e1g1", "e7e8q". */
  uci: string
  from: string
  to: string
  piece: PieceSymbol
  captured?: PieceSymbol
  promotion?: PieceSymbol
  isCastle: boolean
  isEnPassant: boolean
  fenBefore: string
  fenAfter: string
}

export type PieceSymbol = 'p' | 'n' | 'b' | 'r' | 'q' | 'k'

export interface ParsedGame {
  headers: Record<string, string>
  /** FEN of the starting position (standard start unless SetUp/FEN given). */
  startFen: string
  /** True when the game started from a custom FEN. */
  customStart: boolean
  moves: GameMove[]
  /** moves.length + 1 entries: position before each move, then the final one. */
  positions: GamePosition[]
  result: string
  white: string
  black: string
}
