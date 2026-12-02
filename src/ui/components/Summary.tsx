import { CLASSIFICATIONS, CLASSIFICATION_LABEL } from '../../core/classify/types'
import type { GameReview } from '../../core/review/buildReview'
import { ClassIcon } from './ClassIcon'
import type { EstimateResult } from '../../core/accuracy/chessComEstimate'
import estimateConfig from '../../config/chessComEstimate.json'

interface Props {
  review: GameReview
  onJump: (ply: number) => void
  siteAccuracy?: { white: number; black: number } | null
  siteName?: string
  /** Chess.com-style estimates per player (shown only where the fit is trustworthy). */
  estimates?: { white: EstimateResult; black: EstimateResult }
}

export function Summary({ review, onJump, siteAccuracy, siteName, estimates }: Props) {
  const { game, accuracy, counts, opening, keyMoments, provisional } = review
  // While the final pass runs, accuracy is a rough whole number marked with ~.
  const fmt = (a: number | null) => (a == null ? '—' : provisional ? `~${Math.round(a)}` : a.toFixed(1))

  return (
    <section className={`summary${provisional ? ' is-provisional' : ''}`} aria-label="Game summary">
      <table className="summary__table">
        <thead>
          <tr>
            <th />
            <th scope="col">{game.white}</th>
            <th scope="col">{game.black}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="summary__accuracy">
            <th scope="row">Accuracy</th>
            <td>
              {fmt(accuracy.white)}
              {estimates && <Estimate result={estimates.white} />}
            </td>
            <td>
              {fmt(accuracy.black)}
              {estimates && <Estimate result={estimates.black} />}
            </td>
          </tr>
          {siteAccuracy && (
            <tr className="muted">
              <th scope="row">{siteName ?? 'Site'} accuracy</th>
              <td>{siteAccuracy.white.toFixed(1)}</td>
              <td>{siteAccuracy.black.toFixed(1)}</td>
            </tr>
          )}
          {CLASSIFICATIONS.map((c) => (
            <tr key={c}>
              <th scope="row">
                <ClassIcon type={c} /> {CLASSIFICATION_LABEL[c]}
              </th>
              <td>{counts.w[c]}</td>
              <td>{counts.b[c]}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="summary__opening">
        <span className="muted">Opening: </span>
        {opening ? `${opening.name} (${opening.eco})` : game.customStart ? 'Custom start position' : 'Unknown'}
      </p>

      {keyMoments.length > 0 && (
        <div className="key-moments">
          <h3>Key moments</h3>
          <ul>
            {keyMoments.map((k) => (
              <li key={k.ply}>
                <button className="key-moments__item" onClick={() => onJump(k.ply)}>
                  <ClassIcon type={k.classification} /> {k.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

const ranges = estimateConfig.validRatingRanges as number[][]
const ratingSpan = ranges.length ? `${Math.min(...ranges.map((r) => r[0]))}–${Math.max(...ranges.map((r) => r[1]))}` : ''
const errorRange = (estimateConfig as { crossValidatedErrorRange?: { p80: number; p90: number } | null }).crossValidatedErrorRange
// Rounded up so the stated range is never tighter than what was measured.
const errorText = errorRange
  ? `Usually within ${Math.ceil(errorRange.p80)} points of Chess.com's number (8 in 10 tested players) and within ` +
    `${Math.ceil(errorRange.p90)} for 9 in 10, but sometimes more. `
  : ''
const ESTIMATE_TOOLTIP =
  `Approximate. Chess.com's own accuracy formula is private, so this is estimated from the average ` +
  `quality of each move, fitted on ${estimateConfig.fittedOn.games} reviewed Chess.com games ` +
  `(players rated ${ratingSpan}). ${errorText}` +
  `Shown only for Chess.com ratings and engine settings where it was tested. ` +
  `The large number is Cherry's own accuracy (Lichess method).`

/** Small "Chess.com-style estimate" under the main accuracy, with an explanatory tooltip. */
function Estimate({ result }: { result: EstimateResult }) {
  if (!result.ok) return null
  return (
    <span className="summary__estimate" title={ESTIMATE_TOOLTIP} tabIndex={0} aria-label={`Chess.com-style estimate ${Math.round(result.value)}. ${ESTIMATE_TOOLTIP}`}>
      ≈{Math.round(result.value)}
      <span className="summary__estimate-label">Chess.com-style estimate</span>
    </span>
  )
}
