import type { GameSummary } from '../../sources/types'

interface Props {
  games: GameSummary[]
  onPick: (g: GameSummary) => void
  /** Highlights this player's side and result. */
  username?: string
}

export function GameList({ games, onPick, username }: Props) {
  if (games.length === 0) return <p className="muted">No games found.</p>
  const me = username?.toLowerCase()
  return (
    <ul className="game-list" aria-label="Games">
      {games.map((g) => {
        const outcome = me ? outcomeFor(g, me) : null
        return (
          <li key={g.id}>
            <button className="game-list__item" onClick={() => onPick(g)} disabled={!g.supported}>
              <span className="game-list__players">
                {player(g.white.name, g.white.rating)} <span className="muted">vs</span> {player(g.black.name, g.black.rating)}
              </span>
              <span className="game-list__meta muted">
                {outcome && <span className={`game-list__outcome game-list__outcome--${outcome.toLowerCase()}`}>{outcome}</span>}
                {outcome && ' · '}
                {g.result}
                {g.speed && ` · ${g.speed}`}
                {g.endTime && ` · ${g.endTime.toLocaleDateString()}`}
                {!g.supported && ' · variant not supported'}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function player(name: string, rating: number | null) {
  return rating ? `${name} (${rating})` : name
}

function outcomeFor(g: GameSummary, me: string): string | null {
  const side = g.white.name.toLowerCase() === me ? 'w' : g.black.name.toLowerCase() === me ? 'b' : null
  if (!side || g.result === '*') return null
  if (g.result === '1/2-1/2') return 'Draw'
  return (g.result === '1-0') === (side === 'w') ? 'Won' : 'Lost'
}
