import { Chess } from 'chess.js'
import type { MoveReview } from '../core/review/buildReview'

export interface LineMove {
  san: string
  /** "e2e4" form, for the board highlight. */
  uci: string
  to: string
  /** Position after this move. */
  fen: string
  /** "10." or "10…" before the move, where a move number belongs. */
  label: string
}

/**
 * The engine's best line from the position before a move, replayed so the
 * board can show it. It always starts with the best move the review names;
 * a line that doesn't is cut back to that one move.
 */
export function bestLine(move: MoveReview): LineMove[] {
  if (!move.bestMoveSan) return []
  const sans = move.bestLineSan[0] === move.bestMoveSan ? move.bestLineSan : [move.bestMoveSan]
  const board = new Chess(move.move.fenBefore)
  const out: LineMove[] = []
  for (const san of sans) {
    const white = board.turn() === 'w'
    const number = board.moveNumber()
    let m
    try {
      m = board.move(san)
    } catch {
      break // stop at anything illegal
    }
    out.push({
      san: m.san,
      uci: m.from + m.to + (m.promotion ?? ''),
      to: m.to,
      fen: board.fen(),
      label: white ? `${number}.` : out.length === 0 ? `${number}…` : '',
    })
  }
  return out
}
