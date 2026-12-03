import { detectSacrifice } from '../chess/material'
import type { Score } from '../eval/score'
import { winningChances } from '../eval/winPercent'
import type { Color, GameMove } from '../types'
import { lichessJudgment } from './judgment'
import { BAND, BRILLIANT, GREAT, MISS } from './thresholds'
import type { Classification, Judgment, MoveFacts } from './types'

export interface ClassifyInput {
  move: GameMove
  /** White-POV eval before the move (the engine's best line). */
  before: Score
  /** White-POV eval after the move. */
  after: Score
  /** Engine's best move in the position before (UCI). */
  bestMove: string | null
  /** White-POV score of the engine's second-best move, if one was searched (targeted search or MultiPV 2). */
  secondBest: Score | null
  /** The move is inside the opening book (and so were all earlier moves). */
  isBook: boolean
  /** The opponent's previous move (for Miss / recapture detection). */
  previous: { move: GameMove; judgment: Judgment | null } | null
}

export interface ClassifyResult {
  classification: Classification
  /** What Lichess would call this move (independent of Book/Miss relabelling). */
  judgment: Judgment | null
  facts: MoveFacts
}

/**
 * Mover-POV win% on the *uncapped* curve. Mates count as 100 / 0 so that
 * "still mating" vs "no longer mating" is visible; Lichess-style mate
 * judgments are handled separately in judgment.ts.
 */
export function judgmentWin(score: Score, color: Color): number {
  const sign = color === 'w' ? 1 : -1
  switch (score.kind) {
    case 'cp':
      return 50 + 50 * winningChances(score.cp * sign)
    case 'mate':
      return score.moves * sign > 0 ? 100 : 0
    case 'checkmate':
      return score.winner === color ? 100 : 0
  }
}

function mateInFor(score: Score, color: Color): number | null {
  if (score.kind !== 'mate') return null
  const n = color === 'w' ? score.moves : -score.moves
  return n
}

export function classifyMove(input: ClassifyInput): ClassifyResult {
  const { move, before, after, bestMove, secondBest, isBook, previous } = input
  const c = move.color

  const playedIsBest = bestMove != null && bestMove === move.uci
  const winBefore = judgmentWin(before, c)
  const winAfter = judgmentWin(after, c)
  // The best move by definition loses nothing; ignore eval jitter between searches.
  const loss = playedIsBest ? 0 : Math.max(0, winBefore - winAfter)
  const secondBestWin = secondBest ? judgmentWin(secondBest, c) : null

  const mateBefore = mateInFor(before, c)
  const mateAfter = mateInFor(after, c)
  const deliversMate = after.kind === 'checkmate' && after.winner === c
  const stillMating = deliversMate || (mateAfter != null && mateAfter > 0)
  const missedMateIn = mateBefore != null && mateBefore > 0 && !stillMating ? mateBefore : null
  const allowsMateIn = mateAfter != null && mateAfter < 0 ? -mateAfter : null

  const isRecapture =
    previous != null && previous.move.captured != null && previous.move.to === move.to && move.captured != null

  const sacrifice = detectSacrifice(move.fenBefore, move.fenAfter, move)

  const facts: MoveFacts = {
    winBefore,
    winAfter,
    loss,
    playedIsBest,
    secondBestWin,
    missedMateIn,
    allowsMateIn,
    deliversMate,
    sacrifice: sacrifice && sacrifice.amount >= 1 ? sacrifice : null,
    isRecapture,
  }

  const judgment = lichessJudgment(before, after, c, playedIsBest)
  const result = (classification: Classification): ClassifyResult => ({ classification, judgment, facts })

  if (isBook) return result('book')

  if (judgment) {
    if (judgment === 'blunder') return result('blunder')
    const punishable = previous?.judgment === 'mistake' || previous?.judgment === 'blunder'
    const hadChance = winBefore >= MISS.minWinBefore
    if ((punishable && hadChance) || missedMateIn != null) return result('miss')
    return result(judgment)
  }

  // No Lichess judgment: the move lost less than 5 win% (or kept a mate).
  if (
    loss <= BRILLIANT.maxLoss &&
    sacrifice != null &&
    sacrifice.amount >= BRILLIANT.minSacrifice &&
    winAfter >= BRILLIANT.minWinAfter &&
    !alreadyWinning(before, secondBest, c) &&
    !isRecapture
  ) {
    return result('brilliant')
  }

  if (
    playedIsBest &&
    secondBestWin != null &&
    winBefore - secondBestWin >= GREAT.minGapToSecond &&
    secondBestWin < GREAT.maxSecondWin &&
    !isRecapture &&
    !deliversMate // mate in one is "Best", not a hard-to-find "Great"
  ) {
    return result('great')
  }

  if (playedIsBest || loss < BAND.best) return result('best')
  if (loss < BAND.excellent) return result('excellent')
  return result('good')
}

/**
 * Whether classifyMove can use the second-best line for this move, so the
 * engine only searches for it where it matters. It must cover every use of
 * `secondBest` in classifyMove:
 * - "Great" needs the played move to be the engine's best move;
 * - Brilliant's "already winning" check only matters for a sacrifice made
 *   from an already crushing position.
 * Everywhere else the classification is the same with or without it (tested).
 */
export function needsSecondBest(move: GameMove, before: Score, bestMove: string | null): boolean {
  if (bestMove != null && bestMove === move.uci) return true
  if (judgmentWin(before, move.color) < BRILLIANT.alreadyWinning) return false
  const sacrifice = detectSacrifice(move.fenBefore, move.fenAfter, move)
  return sacrifice != null && sacrifice.amount >= BRILLIANT.minSacrifice
}

/** Both the best and second-best moves keep a crushing position: nothing needed finding. */
function alreadyWinning(before: Score, secondBest: Score | null, c: Color): boolean {
  if (!secondBest) return false
  return judgmentWin(before, c) >= BRILLIANT.alreadyWinning && judgmentWin(secondBest, c) >= BRILLIANT.alreadyWinning
}
