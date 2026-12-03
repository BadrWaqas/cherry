import { CLASSIFICATIONS, CLASSIFICATION_LABEL } from '../../core/classify/types'
import type { GameReview } from '../../core/review/buildReview'
import { ClassIcon } from './ClassIcon'
import type { EstimateResult } from '../../core/accuracy/chessComEstimate'
import estimateConfig from '../../config/chessComEstimate.json'

interface AccuracyProps {
  review: GameReview
  ratings?: { white: number | null; black: number | null }
  siteAccuracy?: { white: number; black: number } | null
  siteName?: string
  /** Chess.com-style estimates per player (shown only where the fit is trustworthy). */
  estimates?: { white: EstimateResult; black: EstimateResult }
}

/** Each player's accuracy, large, with the Chess.com-style estimate small underneath. */
export function AccuracyHero({ review, ratings, siteAccuracy, siteName, estimates }: AccuracyProps) {
  const { game, accuracy, provisional } = review
  // While the final pass runs, accuracy is a rough whole number marked with ~.
  const fmt = (a: number | null) => (a == null ? '—' : provisional ? `~${Math.round(a)}` : a.toFixed(1))

  const side = (color: 'white' | 'black') => (
    <div className="accuracy__side">
      <div className="accuracy__player">
        <i className={`accuracy__dot accuracy__dot--${color}`} aria-hidden="true" />
        <span className="accuracy__name">{game[color]}</span>
        {ratings?.[color] ? <span className="accuracy__rating muted">{ratings[color]}</span> : null}
      </div>
      <div className="accuracy__num" aria-label={`${game[color]} accuracy ${fmt(accuracy[color])}`}>
        {fmt(accuracy[color])}
      </div>
      {estimates && <Estimate result={estimates[color]} />}
      {siteAccuracy && (
        <div className="accuracy__site muted">
          {siteName ?? 'Site'} accuracy {siteAccuracy[color].toFixed(1)}
        </div>
      )}
    </div>
  )

  return (
    <section className={`card accuracy${provisional ? ' is-provisional' : ''}`} aria-label="Accuracy">
      {side('white')}
      {side('black')}
      <div className="accuracy__caption label" aria-hidden="true">
        <span>Accuracy</span>
        <span>{provisional ? 'Quick estimate' : 'Lichess method'}</span>
      </div>
    </section>
  )
}

/** How many moves of each kind each player made, and the opening. */
export function Breakdown({ review }: { review: GameReview }) {
  const { game, counts, opening, provisional } = review
  return (
    <>
      <section className={`card breakdown${provisional ? ' is-provisional' : ''}`} aria-label="Move breakdown">
        <table className="breakdown__table">
          <thead>
            <tr>
              <th>
                <span className="visually-hidden">Move type</span>
              </th>
              <th scope="col">{game.white}</th>
              <th scope="col">{game.black}</th>
            </tr>
          </thead>
          <tbody>
            {CLASSIFICATIONS.map((c) => (
              <tr key={c}>
                <th scope="row">
                  <span className="breakdown__kind">
                    <ClassIcon type={c} /> {CLASSIFICATION_LABEL[c]}
                  </span>
                </th>
                <td className={counts.w[c] ? '' : 'is-zero'}>{counts.w[c]}</td>
                <td className={counts.b[c] ? '' : 'is-zero'}>{counts.b[c]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="card opening">
        <span className="label">Opening</span>
        <span>{opening ? `${opening.name} (${opening.eco})` : game.customStart ? 'Custom start position' : 'Unknown'}</span>
      </p>
    </>
  )
}

/** The few moments most worth jumping to. */
export function KeyMoments({ review, onJump }: { review: GameReview; onJump: (ply: number) => void }) {
  const { keyMoments } = review
  if (keyMoments.length === 0) {
    return <p className="card key-moments key-moments--empty muted">No big swings in this game.</p>
  }
  return (
    <section className="card key-moments" aria-label="Key moments">
      <ul>
        {keyMoments.map((k) => {
          // Titles read "12. Nxe5: White blunders": the move in bold, the rest underneath.
          const cut = k.title.indexOf(': ')
          const head = cut > 0 ? k.title.slice(0, cut) : k.title
          const rest = cut > 0 ? k.title.slice(cut + 2) : ''
          return (
            <li key={k.ply}>
              <button className="key-moments__item" onClick={() => onJump(k.ply)}>
                <ClassIcon type={k.classification} size="md" />
                <span className="key-moments__text">
                  <b>{head}</b>
                  {rest && <span className="muted">{rest}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const ranges = estimateConfig.validRatingRanges as number[][]
const ratingSpan = ranges.length ? `${Math.min(...ranges.map((r) => r[0]))}–${Math.max(...ranges.map((r) => r[1]))}` : ''
const errorRange = (estimateConfig as { errorRange?: { p80: number; p90: number } | null }).errorRange
// Rounded up so the stated range is never tighter than what was measured.
const errorText = errorRange
  ? `Usually within ${Math.ceil(errorRange.p80)} points of Chess.com's number (8 in 10 tested players) and within ` +
    `${Math.ceil(errorRange.p90)} for 9 in 10, but sometimes more. `
  : ''
const ESTIMATE_TOOLTIP =
  `Approximate. Chess.com's own accuracy formula is private, so this is estimated from the average ` +
  `quality of each move, fitted on ${estimateConfig.fittedOn.games} reviewed Chess.com games ` +
  `(players rated ${ratingSpan}). ${errorText}` +
  `Shown only for Chess.com ratings and engine settings where it was tested, and for players ` +
  `with at least ${estimateConfig.minMoves} moves (shorter games miss by more). ` +
  `The large number is Cherry's own accuracy (Lichess method).`

const TOO_SHORT_TIP =
  `The Chess.com-style estimate needs at least ${estimateConfig.minMoves} moves from a player. ` +
  `In shorter games it missed Chess.com's number by noticeably more in testing, so it is left out. ` +
  `The large number is Cherry's own accuracy (Lichess method).`

/**
 * Small "Chess.com-style estimate" under the main accuracy. The explanation
 * shows on hover, keyboard focus or a tap (title tooltips never show on phones).
 */
function Estimate({ result }: { result: EstimateResult }) {
  if (!result.ok && result.reason === 'too-few-moves')
    return (
      <span className="accuracy__estimate accuracy__estimate--none" tabIndex={0} aria-label={`Game too short for a Chess.com-style estimate. ${TOO_SHORT_TIP}`}>
        Game too short for a <span className="accuracy__estimate-label">Chess.com-style estimate</span>
        <span className="accuracy__tip" aria-hidden="true">
          {TOO_SHORT_TIP}
        </span>
      </span>
    )
  if (!result.ok) return null
  return (
    <span className="accuracy__estimate" tabIndex={0} aria-label={`Chess.com-style estimate ${Math.round(result.value)}. ${ESTIMATE_TOOLTIP}`}>
      ≈{Math.round(result.value)} <span className="accuracy__estimate-label">Chess.com-style estimate</span>
      <span className="accuracy__tip" aria-hidden="true">
        {ESTIMATE_TOOLTIP}
      </span>
    </span>
  )
}
