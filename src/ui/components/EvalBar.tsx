import { formatScore, type Score } from '../../core/eval/score'

/**
 * The white share is White's win%. Vertical beside the board on wide screens
 * (flips with the board), horizontal above it on phones (CSS decides).
 */
export function EvalBar({ whiteWin, score, orientation }: { whiteWin: number; score: Score; orientation: 'white' | 'black' }) {
  const white = Math.max(0, Math.min(100, whiteWin))
  const label = formatScore(score)
  const whiteAhead = white >= 50
  const plus = label.startsWith('+')
  return (
    <div
      className={`eval-bar ${orientation === 'black' ? 'eval-bar--flipped' : ''}`}
      role="meter"
      aria-label="Evaluation"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={label}
      style={{ '--white-share': `${white}%` } as React.CSSProperties}
    >
      <div className="eval-bar__track">
        <div className="eval-bar__white" />
      </div>
      <span className={`eval-bar__label ${whiteAhead ? 'eval-bar__label--white' : 'eval-bar__label--black'}`} aria-hidden="true">
        {plus && <span className="eval-bar__plus">+</span>}
        {plus ? label.slice(1) : label}
      </span>
    </div>
  )
}
