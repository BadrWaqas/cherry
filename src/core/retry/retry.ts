/**
 * "Retry the move": the player tries another move in the position before a
 * mistake, and it is judged exactly like a move in the review: the same
 * engine and depth evaluate the new position, and classifyMove labels it
 * against the review's own evaluation of the position before.
 */
import { Chess } from 'chess.js'
import { terminalOf } from '../chess/pgn'
import { classifyMove } from '../classify/classify'
import { lichessJudgment } from '../classify/judgment'
import type { Classification, Judgment, MoveFacts } from '../classify/types'
import type { Score } from '../eval/score'
import type { OpeningBook } from '../openings/book'
import type { GameReview, PositionEvalInput } from '../review/buildReview'
import { countBookMoves } from '../openings/book'
import type { Color, GameMove, ParsedGame, PieceSymbol } from '../types'

/** Labels that count as finding a good move. */
export const CORRECT_CLASSES: readonly Classification[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book']

/** Labels a move can be retried from (inaccuracies only when asked for). */
export const RETRY_CLASSES: readonly Classification[] = ['mistake', 'miss', 'blunder']

export function canRetry(c: Classification, includeInaccuracies = true): boolean {
  return RETRY_CLASSES.includes(c) || (includeInaccuracies && c === 'inaccuracy')
}

/** A position to retry: the move as played, and the review's evals around it. */
export interface RetryTarget {
  /** Unique within a practice session ("<game id>:<ply>"). */
  id: string
  gameId: string
  game: ParsedGame
  /** The move being retried (1-based). */
  ply: number
  color: Color
  /** Eval of the position before the move (best move, score, second-best line if searched). */
  before: PositionEvalInput
  /** Eval of the position after the move as played. */
  afterPlayed: Score
  /** Depth the evals came from; attempts are searched to the same depth. */
  depth: number
  played: { san: string; uci: string; classification: Classification; label: string }
  previous: { move: GameMove; judgment: Judgment | null } | null
  /** Every earlier move was a book move, so a book reply is labelled Book as in the review. */
  inBook: boolean
}

export function targetFromReview(review: GameReview, ply: number, depth: number, gameId = 'game'): RetryTarget {
  const m = review.moves[ply - 1]
  const prev = review.moves[ply - 2]
  return {
    id: `${gameId}:${ply}`,
    gameId,
    game: review.game,
    ply,
    color: m.move.color,
    before: review.evals[ply - 1],
    afterPlayed: review.evals[ply].score,
    depth,
    played: {
      san: m.move.san,
      uci: m.move.uci,
      classification: m.classification,
      label: `${m.move.moveNumber}${m.move.color === 'w' ? '.' : '…'} ${m.move.san}`,
    },
    previous: prev ? { move: prev.move, judgment: prev.judgment } : null,
    inBook: !review.game.customStart && (prev ? prev.isBook : true),
  }
}

/**
 * The same target as targetFromReview, built from the game and its evals
 * without rebuilding the whole review (My stats keeps only a summary of each
 * game). `classification` is the move's label from the review.
 */
export function targetFromEvals(
  game: ParsedGame,
  evals: readonly PositionEvalInput[],
  book: OpeningBook | null,
  ply: number,
  classification: Classification,
  depth: number,
  gameId = 'game',
): RetryTarget {
  const m = game.moves[ply - 1]
  const prev = game.moves[ply - 2]
  const bookMoves = book && !game.customStart ? countBookMoves(game, book) : 0
  return {
    id: `${gameId}:${ply}`,
    gameId,
    game,
    ply,
    color: m.color,
    before: evals[ply - 1],
    afterPlayed: evals[ply].score,
    depth,
    played: { san: m.san, uci: m.uci, classification, label: `${m.moveNumber}${m.color === 'w' ? '.' : '…'} ${m.san}` },
    // The same judgment buildReview gives the previous move.
    previous: prev
      ? { move: prev, judgment: lichessJudgment(evals[ply - 2].score, evals[ply - 1].score, prev.color, evals[ply - 2].bestMove === prev.uci) }
      : null,
    inBook: !game.customStart && ply - 1 <= bookMoves,
  }
}

/** The moves of one side worth practising, in game order. */
export function practiceTargets(
  review: GameReview,
  color: Color,
  depth: number,
  opts: { includeInaccuracies?: boolean; gameId?: string } = {},
): RetryTarget[] {
  return review.moves
    .filter((m) => m.move.color === color && !m.provisional && canRetry(m.classification, opts.includeInaccuracies ?? false))
    .map((m) => targetFromReview(review, m.ply, depth, opts.gameId))
}

export interface Attempt {
  move: GameMove
  /** The game with this move in place of the one played (for the engine). */
  branch: ParsedGame
}

/**
 * Plays `from`-`to` in the position before the target move. Null if illegal.
 * The game is replayed from its start, so repetitions are known exactly.
 */
export function makeAttempt(target: RetryTarget, from: string, to: string, promotion?: PieceSymbol): Attempt | null {
  const { game, ply } = target
  const board = new Chess(game.startFen)
  for (const m of game.moves.slice(0, ply - 1)) board.move({ from: m.from, to: m.to, promotion: m.promotion })
  const fenBefore = board.fen()
  let played
  try {
    played = board.move({ from, to, promotion })
  } catch {
    return null
  }
  const move: GameMove = {
    ply,
    moveNumber: Number(fenBefore.split(' ')[5]),
    color: played.color as Color,
    san: played.san,
    uci: played.lan,
    from: played.from,
    to: played.to,
    piece: played.piece as PieceSymbol,
    captured: played.captured as PieceSymbol | undefined,
    promotion: played.promotion as PieceSymbol | undefined,
    isCastle: played.isKingsideCastle() || played.isQueensideCastle(),
    isEnPassant: played.isEnPassant(),
    fenBefore,
    fenAfter: board.fen(),
  }
  const branch: ParsedGame = {
    ...game,
    moves: [...game.moves.slice(0, ply - 1), move],
    positions: [
      ...game.positions.slice(0, ply),
      { index: ply, fen: board.fen(), sideToMove: board.turn() as Color, inCheck: board.inCheck(), terminal: terminalOf(board) },
    ],
  }
  return { move, branch }
}

/** Whether moving a pawn from-to needs a promotion piece. */
export function needsPromotion(fen: string, from: string, to: string): boolean {
  const board = new Chess(fen)
  const piece = board.get(from as Parameters<Chess['get']>[0])
  if (!piece || piece.type !== 'p') return false
  if (!((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'))) return false
  return board.moves({ square: from as Parameters<Chess['get']>[0], verbose: true }).some((m) => m.to === to)
}

export interface AttemptResult {
  move: GameMove
  classification: Classification
  correct: boolean
  facts: MoveFacts
  scoreAfter: Score
  /** The engine's best move from the position before. */
  isEngineBest: boolean
  /** The same move as in the game. */
  isPlayed: boolean
}

/** Labels an attempt from the eval of the position after it (pure). */
export function judgeAttempt(target: RetryTarget, move: GameMove, scoreAfter: Score, isBook: boolean): AttemptResult {
  const { classification, facts } = classifyMove({
    move,
    before: target.before.score,
    after: scoreAfter,
    bestMove: target.before.bestMove,
    secondBest: target.before.lines[1]?.score ?? null,
    isBook,
    previous: target.previous,
  })
  return {
    move,
    classification,
    correct: CORRECT_CLASSES.includes(classification),
    facts,
    scoreAfter,
    isEngineBest: move.uci === target.before.bestMove,
    isPlayed: move.uci === target.played.uci,
  }
}

/** Evaluates the position after an attempt (one line, the target's depth). */
export type EvaluateAfter = (branch: ParsedGame, index: number, depth: number, signal?: AbortSignal) => Promise<Score>

/**
 * Judges an attempt. The move played in the game reuses the review's eval;
 * anything else is searched by `evaluate` (the app's engine, same depth).
 */
export async function checkAttempt(
  target: RetryTarget,
  attempt: Attempt,
  evaluate: EvaluateAfter,
  book: OpeningBook | null,
  signal?: AbortSignal,
): Promise<AttemptResult> {
  const isBook = target.inBook && book != null && book.isBook(attempt.move.fenAfter)
  if (attempt.move.uci === target.played.uci) return judgeAttempt(target, attempt.move, target.afterPlayed, isBook)
  const score = await evaluate(attempt.branch, target.ply, target.depth, signal)
  return judgeAttempt(target, attempt.move, score, isBook)
}

/** The square of the piece the engine would move (for the hint). */
export function hintSquare(target: RetryTarget): string | null {
  return target.before.bestMove ? target.before.bestMove.slice(0, 2) : null
}

/** Score for the end of a practice session. */
export interface PracticeScore {
  found: number
  total: number
  withHint: number
}

export type PracticeOutcome = 'found' | 'found-with-hint' | 'shown' | 'skipped'

export function practiceScore(outcomes: readonly (PracticeOutcome | undefined)[]): PracticeScore {
  return {
    found: outcomes.filter((o) => o === 'found' || o === 'found-with-hint').length,
    total: outcomes.length,
    withHint: outcomes.filter((o) => o === 'found-with-hint').length,
  }
}
