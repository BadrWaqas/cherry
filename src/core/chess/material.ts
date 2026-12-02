import { Chess, type Square } from 'chess.js'
import type { Color, PieceSymbol } from '../types'

/** Conventional piece values in pawns. */
export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

/** Material balance from `color`'s point of view, in pawns. */
export function materialBalance(fen: string, color: Color): number {
  let total = 0
  for (const ch of fen.split(' ')[0]) {
    const lower = ch.toLowerCase()
    if (!(lower in PIECE_VALUE)) continue
    const value = PIECE_VALUE[lower as PieceSymbol]
    const pieceColor: Color = ch === lower ? 'b' : 'w'
    total += pieceColor === color ? value : -value
  }
  return total
}

/**
 * Static exchange evaluation: how much material the side to move wins by
 * starting a capture sequence on `square` (≥ 0, since it may decline).
 * Uses legal moves only, so pins and checks are respected, and each side
 * captures with its least valuable piece.
 */
export function staticExchange(board: Chess, square: Square): number {
  // Only the pieces attacking the square can capture on it. Generating just
  // their moves (in board order, as a full move list would) is much faster.
  const captures = board
    .attackers(square, board.turn())
    .sort((a, b) => boardOrder(a) - boardOrder(b))
    .flatMap((from) => board.moves({ square: from, verbose: true }))
    .filter((m) => m.to === square && m.captured && m.captured !== 'k')
  if (captures.length === 0) return 0
  captures.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece])
  const m = captures[0]
  const promotionGain = m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0
  const gain = PIECE_VALUE[m.captured!] + promotionGain
  board.move({ from: m.from, to: m.to, promotion: m.promotion ? 'q' : undefined })
  const reply = staticExchange(board, square)
  board.undo()
  return Math.max(0, gain - reply)
}

/** a8 = 0 … h1 = 63: the order chess.js generates moves in. */
function boardOrder(sq: Square): number {
  return (8 - Number(sq[1])) * 8 + (sq.charCodeAt(0) - 97)
}

/**
 * For each of `color`'s pieces (not the king), the material the opponent can
 * win by capturing it right now, according to SEE. The opponent must be the
 * side to move in `fen`; otherwise the side to move is flipped (used to ask
 * "what was already hanging before this move?").
 */
export function hangingMaterial(fen: string, color: Color): Map<Square, number> {
  const opponent: Color = color === 'w' ? 'b' : 'w'
  const parts = fen.split(' ')
  if (parts[1] !== opponent) {
    parts[1] = opponent
    parts[3] = '-'
  }
  const result = new Map<Square, number>()
  let board: Chess
  try {
    board = new Chess(parts.join(' '), { skipValidation: true })
  } catch {
    return result
  }
  for (const row of board.board()) {
    for (const sq of row) {
      if (!sq || sq.color !== color || sq.type === 'k') continue
      const value = staticExchange(board, sq.square)
      if (value > 0) result.set(sq.square, value)
    }
  }
  return result
}

export interface SacrificeInfo {
  /** Net material (pawns) the mover gives up if the opponent takes the best offer. */
  amount: number
  /** Square of the piece left to be taken. */
  square: Square
}

/**
 * Detects whether a move gives up material. Compares what the opponent can win
 * after the move with what was already hanging before it, so a piece that was
 * lost anyway (desperado) or a fork that can't be fully parried doesn't count
 * as a sacrifice. Material won by the move itself (captures, promotion) is
 * credited back.
 */
export function detectSacrifice(
  fenBefore: string,
  fenAfter: string,
  move: { from: string; to: string; color: Color },
): SacrificeInfo | null {
  // A pure function of the move, and a review asks about every move again on
  // each live update, so remember recent answers.
  const key = `${fenBefore}|${fenAfter}|${move.from}${move.to}`
  if (sacrificeCache.has(key)) return sacrificeCache.get(key)!
  const result = computeSacrifice(fenBefore, fenAfter, move)
  if (sacrificeCache.size >= SACRIFICE_CACHE_SIZE) sacrificeCache.delete(sacrificeCache.keys().next().value!)
  sacrificeCache.set(key, result)
  return result
}

const SACRIFICE_CACHE_SIZE = 2000
const sacrificeCache = new Map<string, SacrificeInfo | null>()

function computeSacrifice(fenBefore: string, fenAfter: string, move: { from: string; to: string; color: Color }): SacrificeInfo | null {
  const color = move.color
  const gained = materialBalance(fenAfter, color) - materialBalance(fenBefore, color)
  const before = hangingMaterial(fenBefore, color)
  const after = hangingMaterial(fenAfter, color)

  let best: SacrificeInfo | null = null
  for (const [square, value] of after) {
    // The moved piece is compared with what it risked on its old square.
    const baseline = square === move.to ? (before.get(move.from as Square) ?? 0) : (before.get(square) ?? 0)
    const amount = value - Math.max(baseline, 0) - gained
    if (!best || amount > best.amount) best = { amount, square }
  }
  return best && best.amount > 0 ? best : null
}
