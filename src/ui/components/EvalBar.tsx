import { formatScore, type Score } from '../../core/eval/score'

/** Vertical bar: the white share is White's win%. Flips with the board. */
export function EvalBar({ whiteWin, score, orientation }: { whiteWin: number; score: Score; orientation: 'white' | 'black' }) {
  const white = Math.max(0, Math.min(100, whiteWin))
  const label = formatScore(score)
  const whiteAhead = white >= 50
  return (
    <div
      className={`eval-bar ${orientation === 'black' ? 'eval-bar--flipped' : ''}`}
      role="meter"
      aria-label="Evaluation"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={label}
    >
      <div className="eval-bar__white" style={{ height: `${white}%` }} />
      <span className={`eval-bar__label ${whiteAhead ? 'eval-bar__label--white' : 'eval-bar__label--black'}`}>
        {label.replace(/^\+/, '')}
      </span>
    </div>
  )
}
