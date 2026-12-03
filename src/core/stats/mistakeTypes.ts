import { Chess } from 'chess.js'
import { PIECE_VALUE, staticExchange } from '../chess/material'
import { parseUci } from '../chess/notation'
import type { Classification } from '../classify/types'
import type { MoveReview } from '../review/buildReview'

/**
 * Mistake patterns that can be read reliably from the engine's output and the
 * position. Only moves rated Mistake, Miss or Blunder are checked, so every
 * pattern is also a real loss (10%+ win chance).
 */
export type MistakeType = 'allowed-mate' | 'missed-mate' | 'hanging-piece' | 'missed-capture'

export const MISTAKE_TYPES: readonly MistakeType[] = ['hanging-piece', 'missed-capture', 'missed-mate', 'allowed-mate']

/** Classifications counted as errors in the stats (not inaccuracies). */
export const ERROR_CLASSES: readonly Classification[] = ['mistake', 'miss', 'blunder']

export const isError = (c: Classification) => ERROR_CLASSES.includes(c)

/** A piece counts as hanging / a capture as winning from this much material (pawns): a knight or bishop. */
export const MIN_MATERIAL = 3

/**
 * The patterns a move shows (several can apply).
 * - allowed-mate: after the move the opponent has a forced mate.
 * - missed-mate: the mover had a forced mate and the move lets it go.
 * - hanging-piece: the move leaves at least a minor piece's worth of material
 *   to be won by captures (static exchange, compared with what was already
 *   hanging), and the engine's best reply is a capture on that square.
 * - missed-capture: the engine's best move was a capture that wins at least
 *   a minor piece's worth of material once the exchanges on that square are
 *   done, and the move played wasn't a capture on that square.
 * `replyBestMove` is the engine's best move in the position after the move.
 */
export function mistakeTypes(move: MoveReview, replyBestMove: string | null): MistakeType[] {
  if (!isError(move.classification)) return []
  const { facts } = move
  const out: MistakeType[] = []
  if (facts.allowsMateIn != null) out.push('allowed-mate')
  if (facts.missedMateIn != null) out.push('missed-mate')
  if (facts.sacrifice && facts.sacrifice.amount >= MIN_MATERIAL && replyBestMove) {
    const reply = safeUci(replyBestMove)
    if (reply && reply.to === facts.sacrifice.square && capturedOn(move.move.fenAfter, replyBestMove) != null) out.push('hanging-piece')
  }
  if (move.bestMove && move.bestMove !== move.move.uci) {
    const best = safeUci(move.bestMove)
    const playedSameSquare = move.move.captured != null && best != null && move.move.to === best.to
    if (best && !playedSameSquare && captureGain(move.move.fenBefore, move.bestMove) >= MIN_MATERIAL) out.push('missed-capture')
  }
  return out
}

function safeUci(uci: string) {
  try {
    return parseUci(uci)
  } catch {
    return null
  }
}

/** The piece a move captures in this position, or null (also null if illegal). */
function capturedOn(fen: string, uci: string): string | null {
  try {
    const m = new Chess(fen).move(parseUci(uci))
    return m.captured ?? null
  } catch {
    return null
  }
}

/**
 * Material won by this capture once the opponent's best recaptures on the
 * same square are done (0 if it isn't a capture or loses material).
 */
export function captureGain(fen: string, uci: string): number {
  try {
    const board = new Chess(fen)
    const m = board.move(parseUci(uci))
    if (!m.captured) return 0
    const gain = PIECE_VALUE[m.captured] + (m.promotion ? PIECE_VALUE[m.promotion] - 1 : 0)
    return Math.max(0, gain - staticExchange(board, m.to))
  } catch {
    return 0
  }
}
