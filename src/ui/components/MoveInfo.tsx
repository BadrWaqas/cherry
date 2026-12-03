import type { Classification } from '../../core/classify/types'
import { formatScore } from '../../core/eval/score'
import type { MoveReview } from '../../core/review/buildReview'
import { ClassIcon } from './ClassIcon'

/** Verdict for the move that led to the current position. */
export function MoveInfo({ move }: { move: MoveReview | null }) {
  if (!move) {
    return (
      <div className="card move-info move-info--start">
        <p className="muted">Starting position. Step through with the arrows, a swipe on the board, or a tap on any move.</p>
      </div>
    )
  }
  const { classification, facts } = move
  const moveText = `${move.move.moveNumber}${move.move.color === 'w' ? '.' : '...'} ${move.move.san}`
  const showBest = !facts.playedIsBest && move.bestMoveSan && classification !== 'book'
  const isBad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(classification)

  return (
    <div className="card move-info" aria-live="polite">
      <div className="move-info__head">
        <ClassIcon type={classification} size="md" />
        <strong className="move-info__verdict">
          {moveText} {VERDICT[classification][0]}{' '}
          <span className="move-info__kind" style={{ color: `var(--class-${classification})` }}>
            {VERDICT[classification][1]}
          </span>
        </strong>
        <span className="move-info__eval">{formatScore(move.scoreAfter)}</span>
      </div>
      <ul className="move-info__facts">
        {showBest && (
          <li>
            {isBad ? 'Best was ' : 'Engine’s top choice: '}
            <span className="move-info__best">{move.bestMoveSan}</span>
          </li>
        )}
        {facts.deliversMate && <li>Checkmate.</li>}
        {facts.missedMateIn != null && <li>Missed a forced mate in {facts.missedMateIn}.</li>}
        {facts.allowsMateIn != null && <li>Allows mate in {facts.allowsMateIn}.</li>}
        {classification === 'brilliant' && facts.sacrifice && (
          <li>Sacrifices material ({facts.sacrifice.amount} pawn{facts.sacrifice.amount === 1 ? '' : 's'}) and it works.</li>
        )}
        {!facts.playedIsBest && classification !== 'book' && (
          <li className="muted">
            Win chance {facts.winBefore.toFixed(0)}% → {facts.winAfter.toFixed(0)}% · move accuracy {move.accuracy.toFixed(0)}
          </li>
        )}
      </ul>
      {move.provisional && classification !== 'book' && (
        <p className="move-info__provisional muted">Quick estimate: the full analysis of this move is still running.</p>
      )}
      {move.bestLineSan.length > 0 && !facts.playedIsBest && classification !== 'book' && (
        <p className="move-info__line muted">Engine line: {move.bestLineSan.slice(0, 6).join(' ')}</p>
      )}
    </div>
  )
}

/** "is a" + the kind of move, which is shown in its classification colour. */
const VERDICT: Record<Classification, [string, string]> = {
  brilliant: ['is', 'brilliant'],
  great: ['is a', 'great move'],
  best: ['is', 'best'],
  excellent: ['is', 'excellent'],
  good: ['is', 'good'],
  book: ['is a', 'book move'],
  inaccuracy: ['is an', 'inaccuracy'],
  mistake: ['is a', 'mistake'],
  miss: ['is a', 'miss'],
  blunder: ['is a', 'blunder'],
}
