import type { Classification } from '../../core/classify/types'
import { formatScore } from '../../core/eval/score'
import type { MoveReview } from '../../core/review/buildReview'
import type { LineMove } from '../bestLine'
import { ClassIcon } from './ClassIcon'
import { BackIcon, NextIcon, RetryIcon } from './Icons'

interface Props {
  move: MoveReview | null
  /** The engine's best line while it is being played out on the board (step 0 = before the best move). */
  preview?: { line: LineMove[]; step: number } | null
  /** Plays the best move (and then the engine's line) on the board; offered when the move wasn't the best. */
  onShowBest?: () => void
  onBackToGame?: () => void
  /** Try another move in the position before (offered for Inaccuracies, Mistakes, Misses and Blunders). */
  onRetry?: () => void
}

/** Verdict for the move that led to the current position. */
export function MoveInfo({ move, preview, onShowBest, onBackToGame, onRetry }: Props) {
  if (!move) {
    return (
      <div className="card move-info move-info--start">
        <p className="muted">Starting position</p>
      </div>
    )
  }
  const { classification, facts } = move
  const moveText = `${move.move.moveNumber}${move.move.color === 'w' ? '.' : '...'} ${move.move.san}`
  const showBest = !facts.playedIsBest && move.bestMoveSan && classification !== 'book'
  // A move rated Best (or better) can still differ from the engine's first choice;
  // "Best was" would contradict the verdict there.
  const ratedTop = classification === 'best' || classification === 'great' || classification === 'brilliant'

  return (
    <div className={`card move-info${preview ? ' is-previewing' : ''}`} aria-live="polite">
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
          <li className="move-info__best-row">
            <span>
              {ratedTop ? 'Engine’s top choice was ' : 'Best was '}
              <span className="move-info__best">{move.bestMoveSan}</span>
            </span>
            <span className="move-info__buttons">
              {onRetry && !preview && (
                <button className="move-info__show move-info__retry" onClick={onRetry}>
                  <RetryIcon />
                  Retry
                </button>
              )}
              {/* The same spot toggles back, so it's always right under the board on phones. */}
              {preview ? (
                <button className="move-info__show move-info__show--back" onClick={onBackToGame}>
                  <BackIcon />
                  Back to game
                </button>
              ) : (
                onShowBest && (
                  <button className="move-info__show" onClick={onShowBest}>
                    <NextIcon />
                    Show best move
                  </button>
                )
              )}
            </span>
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
      {preview && (
        <ol className="best-line" aria-label="Best line">
          {preview.line.map((m, i) => (
            <li key={i} className={i + 1 === preview.step ? 'is-current' : undefined} aria-current={i + 1 === preview.step ? 'step' : undefined}>
              {m.label && <span className="best-line__number">{m.label}</span>}
              {m.san}
            </li>
          ))}
        </ol>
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
