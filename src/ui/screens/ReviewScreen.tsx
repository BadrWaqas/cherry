import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { GameReview } from '../../core/review/buildReview'
import type { GameSummary } from '../../sources/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { BackIcon, FirstIcon, FlipIcon, LastIcon, NextIcon, PlusIcon, PrevIcon, SoundOffIcon, SoundOnIcon } from '../components/Icons'
import { CherryMark, Wordmark } from '../components/Logo'
import { MoveInfo } from '../components/MoveInfo'
import { MoveList } from '../components/MoveList'
import { AccuracyHero, Breakdown, KeyMoments } from '../components/Summary'
import { TabPanel, Tabs } from '../components/Tabs'
import { useKeyboardNav } from '../hooks/useKeyboardNav'
import { WIDE_QUERY, useMediaQuery } from '../hooks/useMediaQuery'
import type { Settings } from '../settings'
import { bestLine } from '../bestLine'
import { loadSoundOn, playSound, saveSoundOn, soundForSan } from '../sound'
import { chessComEstimate, type EstimateResult } from '../../core/accuracy/chessComEstimate'
import type { Color } from '../../core/types'

interface Props {
  review: GameReview
  summary: GameSummary
  engine: string
  /** Settings the game was analysed with (the Chess.com-style estimate is calibrated for one setting). */
  settings: Settings
  /** Final analysis still running: the review shows quick-pass results where it hasn't finished. */
  refining?: { done: number; total: number } | null
  refineError?: string
  /** Called with the ply being looked at, so it can be analysed next. */
  onFocus?: (ply: number) => void
  /** Player to orient the board towards (account imports). */
  username?: string
  onBack: () => void
}

type Section = 'summary' | 'moves' | 'breakdown' | 'moments'

// Phones get the summary as a tab under the board; wide screens always show the
// accuracy and graph, so their tabs are the move list, the breakdown and key moments.
const PHONE_TABS = [
  ['summary', 'Summary'],
  ['moves', 'Moves'],
  ['moments', 'Key moments'],
] as const
const WIDE_TABS = [
  ['moves', 'Moves'],
  ['breakdown', 'Breakdown'],
  ['moments', 'Key moments'],
] as const

export function ReviewScreen({ review, summary, engine, settings, refining, refineError, onFocus, username, onBack }: Props) {
  const { game, moves, whiteWin, evals } = review
  const last = moves.length
  const [ply, setPly] = useState(0)
  const [orientation, setOrientation] = useState<'white' | 'black'>(() =>
    username && game.black.toLowerCase() === username.toLowerCase() ? 'black' : 'white',
  )
  const wide = useMediaQuery(WIDE_QUERY)
  const [chosen, setChosen] = useState<Section | null>(null)
  // A section that the other layout doesn't have falls back to its nearest match.
  const section: Section = wide
    ? chosen === 'summary' ? 'breakdown' : (chosen ?? 'moves')
    : chosen === 'breakdown' ? 'summary' : (chosen ?? 'summary')

  const current = ply > 0 ? moves[ply - 1] : null
  // "Show best move": the engine's line from the position before the current move,
  // played on the board. step 0 is that position, step k is after the line's k-th move.
  const line = useMemo(() => (current ? bestLine(current) : []), [current])
  const canShowBest = current != null && !current.facts.playedIsBest && current.classification !== 'book' && line.length > 0
  const [preview, setPreview] = useState<{ ply: number; step: number } | null>(null)
  const previewing = preview && preview.ply === ply && canShowBest ? { line, step: Math.min(preview.step, line.length) } : null
  const shownLineMove = previewing && previewing.step > 0 ? line[previewing.step - 1] : null
  const autoStep = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(autoStep.current), [])

  const showBest = () => {
    setPreview({ ply, step: 0 })
    // Start from the position before the move, then play the best move.
    clearTimeout(autoStep.current)
    autoStep.current = setTimeout(() => setPreview((p) => (p?.step === 0 ? { ...p, step: 1 } : p)), 350)
  }
  const backToGame = useCallback(() => {
    clearTimeout(autoStep.current)
    setPreview(null)
  }, [])

  const go = useCallback(
    (p: number) => {
      backToGame()
      setPly(Math.max(0, Math.min(last, p)))
    },
    [last, backToGame],
  )
  const lineLength = previewing ? line.length : 0
  const nav = useMemo(() => {
    const flip = () => setOrientation((o) => (o === 'white' ? 'black' : 'white'))
    // While the best line is shown, the controls step through it.
    if (lineLength > 0) {
      const step = (to: (s: number) => number) => {
        clearTimeout(autoStep.current)
        setPreview((p) => p && { ...p, step: Math.max(0, Math.min(lineLength, to(p.step))) })
      }
      return {
        prev: () => step((s) => s - 1),
        next: () => step((s) => s + 1),
        first: () => step(() => 0),
        last: () => step(() => lineLength),
        flip,
        exit: backToGame,
      }
    }
    return {
      prev: () => setPly((p) => Math.max(0, p - 1)),
      next: () => setPly((p) => Math.min(last, p + 1)),
      first: () => setPly(0),
      last: () => setPly(last),
      flip,
    }
  }, [last, lineLength, backToGame])
  useKeyboardNav(nav)

  // Move sounds: the move's own sound going forward or jumping to a move, a plain
  // one stepping back. Nothing when only the analysis updates.
  const [soundOn, setSoundOn] = useState(loadSoundOn)
  const toggleSound = () => {
    const on = !soundOn
    setSoundOn(on)
    saveSoundOn(on)
    if (on) playSound('move')
  }
  const step = previewing?.step ?? 0
  const heard = useRef({ ply, step })
  useEffect(() => {
    const before = heard.current
    heard.current = { ply, step }
    if (!soundOn) return
    if (lineLength > 0) {
      if (before.ply !== ply || step === before.step) return
      playSound(step > before.step ? soundForSan(line[step - 1].san) : 'move')
    } else if (ply !== before.ply) {
      if (ply === before.ply - 1) playSound('move')
      else if (ply > 0) playSound(soundForSan(moves[ply - 1].move.san))
    }
  }, [ply, step, soundOn, lineLength, line, moves])
  const isRefining = refining != null
  useEffect(() => {
    if (isRefining && ply > 0) onFocus?.(ply)
  }, [ply, isRefining, onFocus])

  const estimates = useMemo(() => {
    if (review.provisional) return undefined // only for final numbers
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

  const position = game.positions[ply]
  const siteName = summary.source === 'chesscom' ? 'Chess.com' : summary.source === 'lichess' ? 'Lichess' : undefined
  const subtitle = [
    game.result,
    review.opening?.name,
    `${engine} · depth ${review.depth}`,
  ]
    .filter(Boolean)
    .join(' · ')
  // While the best line is shown, the bar shows the evaluation before the move (best play).
  const barPly = previewing ? ply - 1 : ply

  const accuracy = (
    <AccuracyHero
      review={review}
      ratings={{ white: summary.white.rating, black: summary.black.rating }}
      siteAccuracy={summary.siteAccuracy}
      siteName={siteName}
      estimates={estimates}
    />
  )
  const moveInfo = (
    <MoveInfo move={current} preview={previewing} onShowBest={canShowBest ? showBest : undefined} onBackToGame={backToGame} />
  )
  const graph = (
    <div className="card graph-card">
      <span className="graph-card__label label" aria-hidden="true">
        Evaluation · {wide ? 'click' : 'tap'} to jump
      </span>
      <EvalGraph whiteWin={whiteWin} moves={moves} ply={ply} onSelect={go} />
    </div>
  )

  return (
    <div className="review">
      <header className="review__top">
        <button className="review__back" onClick={onBack} aria-label="New game">
          <span className="review__back-icon">
            <BackIcon />
          </span>
          <span className="review__back-plus">
            <PlusIcon />
          </span>
          <span className="review__back-label" aria-hidden="true">
            New game
          </span>
        </button>
        <span className="review__brand" aria-hidden="true">
          <CherryMark size={30} />
          <Wordmark height={24} className="review__wordmark" />
        </span>
        <div className="review__title">
          <h1>
            {game.white} vs {game.black}
          </h1>
          <p className="muted">{subtitle}</p>
        </div>
        <button
          className="review__sound"
          onClick={toggleSound}
          aria-pressed={soundOn}
          aria-label="Move sounds"
          title={soundOn ? 'Mute move sounds' : 'Turn move sounds on'}
        >
          {soundOn ? <SoundOnIcon /> : <SoundOffIcon />}
        </button>
      </header>

      {refining && (
        <div className="review__refining" role="status">
          <span className="review__refining-dot" aria-hidden="true" />
          <span className="review__refining-text">
            Quick review. Refining at depth {settings.depth}: {refining.done} of {refining.total} positions. Moves marked{' '}
            <span className="provisional-mark">~</span> may still change.
          </span>
          <progress max={refining.total} value={refining.done} aria-label="Refining progress" />
        </div>
      )}
      {refineError && (
        <p className="review__refining review__refining--error" role="alert">
          Couldn’t finish the full analysis ({refineError}). These are the quick results.
        </p>
      )}

      <main className="review__layout">
        <section className="review__board-area" aria-label="Board">
          <div className="review__board-row">
            <EvalBar whiteWin={whiteWin[barPly]} score={evals[barPly].score} orientation={orientation} />
            {previewing && current ? (
              <Board
                fen={shownLineMove ? shownLineMove.fen : current.move.fenBefore}
                orientation={orientation}
                playedMove={shownLineMove?.uci ?? null}
                bestMove={shownLineMove ? null : current.bestMove}
                badge={previewing.step === 1 ? { square: line[0].to, type: 'best' } : null}
                preview
                onSwipe={(d) => (d === 'next' ? nav.next() : nav.prev())}
              />
            ) : (
              <Board
                fen={position.fen}
                orientation={orientation}
                playedMove={current?.move.uci ?? null}
                bestMove={current && !current.isBook ? current.bestMove : null}
                badge={current ? { square: current.move.to, type: current.classification } : null}
                onSwipe={(d) => (d === 'next' ? nav.next() : nav.prev())}
              />
            )}
          </div>
          <nav className="review__controls" aria-label="Move navigation">
            <button onClick={nav.first} aria-label="First move">
              <FirstIcon />
            </button>
            <button onClick={nav.prev} aria-label="Previous move">
              <PrevIcon />
            </button>
            <button className="primary" onClick={nav.next} aria-label="Next move">
              <NextIcon />
            </button>
            <button onClick={nav.last} aria-label="Last move">
              <LastIcon />
            </button>
            <button onClick={nav.flip} aria-label="Flip board">
              <FlipIcon />
            </button>
          </nav>
          {wide ? graph : moveInfo}
        </section>

        <aside className="review__side" aria-label="Review">
          {wide && moveInfo}
          {wide && accuracy}
          <Tabs
            tabs={wide ? WIDE_TABS : PHONE_TABS}
            value={section}
            onChange={setChosen}
            label="Review sections"
            idBase="review"
            className="review__tabs"
          />
          <TabPanel idBase="review" value={section} className={`review__panel review__panel--${section}`}>
            {section === 'summary' && (
              <>
                {accuracy}
                {graph}
                <Breakdown review={review} />
              </>
            )}
            {section === 'moves' && (
              <div className="card move-list-card">
                <MoveList moves={moves} ply={ply} onSelect={go} />
              </div>
            )}
            {section === 'breakdown' && <Breakdown review={review} />}
            {section === 'moments' && <KeyMoments review={review} onJump={go} />}
          </TabPanel>
        </aside>
      </main>
    </div>
  )
}
