import { gameAccuracy, meanMoveAccuracy, moveAccuracy } from '../accuracy/accuracy'
import { pvToSan, uciToSan } from '../chess/notation'
import { classifyMove } from '../classify/classify'
import { CLASSIFICATIONS, type Classification, type Judgment, type MoveFacts } from '../classify/types'
import { cappedCp, type Score } from '../eval/score'
import { winPercent, winPercentFor } from '../eval/winPercent'
import { countBookMoves, identifyOpening, type Opening, type OpeningBook } from '../openings/book'
import type { Color, GameMove, ParsedGame } from '../types'
import { findKeyMoments, type KeyMoment } from './keyMoments'

/** Engine output for one position, as produced by engine/analyzeGame. */
export interface PositionEvalInput {
  index: number
  score: Score
  lines: { score: Score; pv: string[] }[]
  bestMove: string | null
  depth: number
}

export interface MoveReview {
  ply: number
  move: GameMove
  classification: Classification
  judgment: Judgment | null
  /** White-POV evals before / after the move. */
  scoreBefore: Score
  scoreAfter: Score
  /** White win% (Lichess, capped) before / after: what the eval bar and graph show. */
  whiteWinBefore: number
  whiteWinAfter: number
  /** Lichess per-move accuracy for the mover. */
  accuracy: number
  bestMove: string | null
  bestMoveSan: string | null
  /** Engine's best line from the position before the move, in SAN. */
  bestLineSan: string[]
  isBook: boolean
  facts: MoveFacts
  /** Still based on the quick first pass; the final analysis of this move hasn't finished. */
  provisional?: boolean
}

export type ClassificationCounts = Record<Classification, number>

export interface GameReview {
  game: ParsedGame
  evals: PositionEvalInput[]
  moves: MoveReview[]
  /** White win% for every position (index 0 = start), for the graph. */
  whiteWin: number[]
  accuracy: { white: number | null; black: number | null }
  /** Plain average of each player's per-move accuracies (input to the Chess.com-style estimate). */
  meanMoveAccuracy: { white: number | null; black: number | null }
  counts: Record<Color, ClassificationCounts>
  /** Lichess-equivalent judgment counts, for comparison with Lichess. */
  judgmentCounts: Record<Color, Record<Judgment, number>>
  opening: Opening | null
  keyMoments: KeyMoment[]
  depth: number
  /** Some numbers are still from the quick first pass (see core/review/progressive). */
  provisional?: boolean
}

export function emptyCounts(): ClassificationCounts {
  return Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as ClassificationCounts
}

/** Combines the parsed game and engine evaluations into a full review. */
export function buildReview(game: ParsedGame, evals: PositionEvalInput[], book: OpeningBook | null): GameReview {
  if (evals.length !== game.positions.length) {
    throw new Error(`Expected ${game.positions.length} evaluations, got ${evals.length}`)
  }
  const bookMoves = book ? countBookMoves(game, book) : 0
  const moves: MoveReview[] = []

  game.moves.forEach((move, i) => {
    const before = evals[i]
    const after = evals[i + 1]
    const prev = moves[i - 1]
    const { classification, judgment, facts } = classifyMove({
      move,
      before: before.score,
      after: after.score,
      bestMove: before.bestMove,
      secondBest: before.lines[1]?.score ?? null,
      isBook: i < bookMoves,
      previous: prev ? { move: prev.move, judgment: prev.judgment } : null,
    })
    const whiteWinBefore = winPercent(before.score)
    const whiteWinAfter = winPercent(after.score)
    moves.push({
      ply: move.ply,
      move,
      classification,
      judgment,
      scoreBefore: before.score,
      scoreAfter: after.score,
      whiteWinBefore,
      whiteWinAfter,
      accuracy: moveAccuracy(winPercentFor(whiteWinBefore, move.color), winPercentFor(whiteWinAfter, move.color)),
      bestMove: before.bestMove,
      bestMoveSan: before.bestMove ? uciToSan(move.fenBefore, before.bestMove) : null,
      bestLineSan: before.lines[0] ? pvToSan(move.fenBefore, before.lines[0].pv, 10) : [],
      isBook: i < bookMoves,
      facts,
    })
  })

  const { counts, judgmentCounts } = countMoves(moves)

  return {
    game,
    evals,
    moves,
    whiteWin: evals.map((e) => winPercent(e.score)),
    accuracy: gameAccuracy(
      evals.map((e) => cappedCp(e.score)),
      game.positions[0].sideToMove,
    ),
    meanMoveAccuracy: {
      white: meanMoveAccuracy(moves.filter((m) => m.move.color === 'w').map((m) => m.accuracy)),
      black: meanMoveAccuracy(moves.filter((m) => m.move.color === 'b').map((m) => m.accuracy)),
    },
    counts,
    judgmentCounts,
    opening: book ? identifyOpening(game, book) : null,
    keyMoments: findKeyMoments(moves),
    depth: Math.max(0, ...evals.map((e) => e.depth)),
  }
}

/** Classification and Lichess-judgment counts per side. */
export function countMoves(moves: readonly MoveReview[]): Pick<GameReview, 'counts' | 'judgmentCounts'> {
  const counts = { w: emptyCounts(), b: emptyCounts() }
  const judgmentCounts = {
    w: { inaccuracy: 0, mistake: 0, blunder: 0 },
    b: { inaccuracy: 0, mistake: 0, blunder: 0 },
  }
  for (const m of moves) {
    counts[m.move.color][m.classification]++
    if (m.judgment) judgmentCounts[m.move.color][m.judgment]++
  }
  return { counts, judgmentCounts }
}
