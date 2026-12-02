import { useCallback, useMemo, useState } from 'react'
import type { GameReview } from '../../core/review/buildReview'
import type { GameSummary } from '../../sources/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { MoveInfo } from '../components/MoveInfo'
import { MoveList } from '../components/MoveList'
import { Summary } from '../components/Summary'
import { useKeyboardNav } from '../hooks/useKeyboardNav'
import type { Settings } from '../settings'
import { chessComEstimate, type EstimateResult } from '../../core/accuracy/chessComEstimate'
import type { Color } from '../../core/types'

interface Props {
  review: GameReview
  summary: GameSummary
  engine: string
  /** Settings the game was analysed with (the Chess.com-style estimate is calibrated for one setting). */
  settings: Settings
  /** Player to orient the board towards (account imports). */
  username?: string
  onBack: () => void
}

export function ReviewScreen({ review, summary, engine, settings, username, onBack }: Props) {
  const { game, moves, whiteWin, evals } = review
  const last = moves.length
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    username && game.black.toLowerCase() === username.toLowerCase() ? 'black' : 'white',
  )

  const go = useCallback((p: number) => setPly(Math.max(0, Math.min(last, p))), [last])
  const nav = useMemo(
    () => ({
      prev: () => setPly((p) => Math.max(0, p - 1)),
      next: () => setPly((p) => Math.min(last, p + 1)),
      first: () => setPly(0),
      last: () => setPly(last),
      flip: () => setOrientation((o) => (o === 'white' ? 'black' : 'white')),
    }),
    [last],
  )
  useKeyboardNav(nav)

  const estimates = useMemo(() => {
    // Ratings are on Chess.com's scale for Chess.com imports, or pasted Chess.com PGNs.
    const ratingIsChessCom = summary.source === 'chesscom' || /chess\.com/i.test(game.headers.Site ?? '')
    const forSide = (c: Color): EstimateResult =>
      chessComEstimate({
        meanMoveAccuracy: c === 'w' ? review.meanMoveAccuracy.white : review.meanMoveAccuracy.black,
        moves: moves.filter((m) => m.move.color === c).length,
        rating: c === 'w' ? summary.white.rating : summary.black.rating,
        ratingIsChessCom,
        engine: { strength: settings.strength, depth: settings.depth },
      })
    return { white: forSide('w'), black: forSide('b') }
  }, [review, moves, summary, game.headers.Site, settings])

  const current = ply > 0 ? moves[ply - 1] : null
  const position = game.positions[ply]

  return (
    <main className="review">
      <header className="review__header">
        <button onClick={onBack}>← New game</button>
        <h2>
          {game.white} vs {game.black} <span className="muted">{game.result}</span>
        </h2>
        <span className="muted review__engine">
          {engine} · depth {review.depth}
        </span>
      </header>

      <div className="review__layout">
        <div className="review__board-area">
          <div className="review__board-row">
            <EvalBar whiteWin={whiteWin[ply]} score={evals[ply].score} orientation={orientation} />
            <Board
              fen={position.fen}
              orientation={orientation}
              playedMove={current?.move.uci ?? null}
              bestMove={current && !current.isBook ? current.bestMove : null}
            />
          </div>
          <div className="review__controls">
            <button onClick={nav.first} aria-label="First move">
              ⏮
            </button>
            <button onClick={nav.prev} aria-label="Previous move">
              ◀
            </button>
            <button onClick={nav.next} aria-label="Next move">
              ▶
            </button>
            <button onClick={nav.last} aria-label="Last move">
              ⏭
            </button>
            <button onClick={nav.flip} aria-label="Flip board">
              ⇅
            </button>
          </div>
          <EvalGraph whiteWin={whiteWin} moves={moves} ply={ply} onSelect={go} />
        </div>

        <aside className="review__side">
          <MoveInfo move={current} />
          <MoveList moves={moves} ply={ply} onSelect={go} />
          <Summary
            review={review}
            onJump={go}
            siteAccuracy={summary.siteAccuracy}
            siteName={summary.source === 'chesscom' ? 'Chess.com' : summary.source === 'lichess' ? 'Lichess' : undefined}
            estimates={estimates}
          />
        </aside>
      </div>
    </main>
  )
}
