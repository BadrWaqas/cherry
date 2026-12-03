import type { GameMove } from '../types'

export type Phase = 'opening' | 'middlegame' | 'endgame'

export const PHASES: readonly Phase[] = ['opening', 'middlegame', 'endgame']

/** The opening is each player's first this many moves... */
export const OPENING_MOVES = 10
/** ...and the endgame starts once this many queens, rooks, bishops and knights (both sides together) or fewer are left. */
export const ENDGAME_PIECES = 6

/** Queens, rooks, bishops and knights on the board, both colours (kings and pawns not counted). */
export function piecesOnBoard(fen: string): number {
  let n = 0
  for (const ch of fen.split(' ')[0]) if ('qrbnQRBN'.includes(ch)) n++
  return n
}

/**
 * The phase of each move, judged on the position before it:
 * - endgame once 6 or fewer pieces (not counting kings and pawns) are left,
 *   and from then on, even if a promotion adds a piece back;
 * - otherwise opening for moves 1–10;
 * - middlegame for everything in between.
 */
export function gamePhases(moves: readonly Pick<GameMove, 'moveNumber' | 'fenBefore'>[]): Phase[] {
  let endgame = false
  return moves.map((m) => {
    endgame ||= piecesOnBoard(m.fenBefore) <= ENDGAME_PIECES
    if (endgame) return 'endgame'
    return m.moveNumber <= OPENING_MOVES ? 'opening' : 'middlegame'
  })
}
