import type { OpeningBook } from '../openings/book'
import type { ParsedGame } from '../types'
import { buildReview, countMoves, type GameReview, type PositionEvalInput } from './buildReview'
import { findKeyMoments } from './keyMoments'

/**
 * Review shown while the final analysis is still running.
 *
 * The quick first pass gives a complete (rougher) review straight away. As
 * final evaluations arrive they replace the quick ones:
 * - the eval graph, bar and accuracy use the newest eval of every position;
 * - a move keeps its quick-pass label until *both* of its positions (before
 *   and after) have their final evals, then switches once to its final label,
 *   so labels don't flicker while half-updated.
 * When every position is final this returns exactly buildReview(final evals).
 */
export function progressiveReview(
  game: ParsedGame,
  quick: GameReview,
  finalEvals: readonly (PositionEvalInput | undefined)[],
  book: OpeningBook | null,
): GameReview {
  const isFinal = game.positions.map((_, i) => finalEvals[i] != null)
  const evals = game.positions.map((_, i) => finalEvals[i] ?? quick.evals[i])
  const current = buildReview(game, evals, book)
  if (isFinal.every(Boolean)) return current

  const moves = current.moves.map((m, i) =>
    isFinal[i] && isFinal[i + 1] ? m : { ...quick.moves[i], provisional: !quick.moves[i].isBook }, // book moves stay book moves
  )
  return {
    ...current,
    moves,
    ...countMoves(moves),
    keyMoments: findKeyMoments(moves),
    provisional: true,
  }
}

/**
 * Order for the final pass: the positions around the quick pass's key
 * moments first (what the summary points to), then the game from the start.
 */
export function finalPassOrder(quick: GameReview): number[] {
  const first = quick.keyMoments.flatMap((k) => [k.ply - 1, k.ply])
  const all = quick.game.positions.map((_, i) => i)
  return [...new Set([...first, ...all])]
}
