import { CLASSIFICATIONS, CLASSIFICATION_LABEL } from '../../core/classify/types'
import type { GameReview } from '../../core/review/buildReview'
import { ClassIcon } from './ClassIcon'

interface Props {
  review: GameReview
  onJump: (ply: number) => void
  siteAccuracy?: { white: number; black: number } | null
  siteName?: string
}

export function Summary({ review, onJump, siteAccuracy, siteName }: Props) {
  const { game, accuracy, counts, opening, keyMoments } = review
  const fmt = (a: number | null) => (a == null ? '—' : a.toFixed(1))

  return (
    <section className="summary" aria-label="Game summary">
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
            <td>{fmt(accuracy.white)}</td>
            <td>{fmt(accuracy.black)}</td>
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
