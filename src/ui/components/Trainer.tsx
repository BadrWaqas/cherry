import { Chess } from 'chess.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { parseUci, uciToSan } from '../../core/chess/notation'
import { CLASSIFICATION_LABEL, type Classification } from '../../core/classify/types'
import { loadOpeningBook, type OpeningBook } from '../../core/openings/book'
import {
  checkAttempt,
  hintSquare,
  makeAttempt,
  needsPromotion,
  practiceScore,
  type AttemptResult,
  type PracticeOutcome,
  type RetryTarget,
} from '../../core/retry/retry'
import type { PieceSymbol } from '../../core/types'
import type { EngineStrength } from '../../engine/browserEngine'
import { evaluateAfter } from '../hooks/useAnalysis'
import { loadSoundOn, playSound, soundForSan } from '../sound'
import { ClassIcon } from './ClassIcon'
import { BackIcon, NextIcon } from './Icons'
import { PlayableBoard } from './PlayableBoard'
import '../styles/stats.css'

interface Props {
  targets: RetryTarget[]
  /** 'single': one move from the review; 'practice': a run through several, with a score. */
  mode: 'single' | 'practice'
  title: string
  backLabel: string
  /** Engine build the target's evals came from (attempts are checked with the same one). */
  strengthOf: (t: RetryTarget) => EngineStrength
  /** A line about where the position comes from (e.g. the opponent and date). */
  context?: (t: RetryTarget) => string | null
  /** Opens the target's game in the review, at that move. */
  onOpenGame?: (t: RetryTarget) => void
  onExit: (last: RetryTarget | null) => void
  /** Practice this many positions at a time. */
  sessionSize?: number
}

type Phase =
  | { kind: 'play' }
  | { kind: 'promote'; from: string; to: string }
  | { kind: 'checking'; san: string; fen: string; uci: string }
  | { kind: 'result'; result: AttemptResult }
  | { kind: 'shown' }
  | { kind: 'error'; message: string }

const PROMOTIONS: [PieceSymbol, string][] = [
  ['q', 'Queen'],
  ['r', 'Rook'],
  ['b', 'Bishop'],
  ['n', 'Knight'],
]

/** "is a" / "is an" / "is" + the label, as in the review's move card. */
const VERDICT: Record<Classification, string> = {
  brilliant: 'is brilliant',
  great: 'is a great move',
  best: 'is the best move',
  excellent: 'is excellent',
  good: 'is good',
  book: 'is a book move',
  inaccuracy: 'is an inaccuracy',
  mistake: 'is a mistake',
  miss: 'is a miss',
  blunder: 'is a blunder',
}

export function Trainer({ targets, mode, title, backLabel, strengthOf, context, onOpenGame, onExit, sessionSize = 10 }: Props) {
  const [sessionStart, setSessionStart] = useState(0)
  const [index, setIndex] = useState(0)
  const [outcomes, setOutcomes] = useState<Record<string, PracticeOutcome>>({})
  const [phase, setPhase] = useState<Phase>({ kind: 'play' })
  const [hintOn, setHintOn] = useState(false)
  const [book, setBook] = useState<OpeningBook | null>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    let alive = true
    loadOpeningBook().then((b) => alive && setBook(b), () => {})
    return () => {
      alive = false
      abort.current?.abort()
    }
  }, [])

  const sessionEnd = mode === 'single' ? targets.length : Math.min(targets.length, sessionStart + sessionSize)
  const finished = index >= sessionEnd
  const target = finished ? null : targets[index]
  const fenBefore = target ? target.game.moves[target.ply - 1].fenBefore : ''
  const orientation = target?.color === 'b' ? 'black' : 'white'
  const side = target?.color === 'b' ? 'Black' : 'White'
  const bestSan = useMemo(() => (target?.before.bestMove ? uciToSan(fenBefore, target.before.bestMove) : null), [target, fenBefore])
  const sound = (san: string) => loadSoundOn() && playSound(soundForSan(san))

  const record = (o: PracticeOutcome) => target && setOutcomes((all) => (all[target.id] ? all : { ...all, [target.id]: o }))

  const reset = () => {
    abort.current?.abort()
    setPhase({ kind: 'play' })
  }
  const goTo = (i: number) => {
    reset()
    setHintOn(false)
    setIndex(i)
  }

  const attempt = async (from: string, to: string, promotion?: PieceSymbol) => {
    if (!target) return false
    const a = makeAttempt(target, from, to, promotion)
    if (!a) return false
    sound(a.move.san)
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setPhase({ kind: 'checking', san: a.move.san, fen: a.move.fenAfter, uci: a.move.uci })
    try {
      const strength = strengthOf(target)
      const result = await checkAttempt(target, a, (b, i, d, s) => evaluateAfter(strength, b, i, d, s), book, ctrl.signal)
      if (ctrl.signal.aborted) return true
      setPhase({ kind: 'result', result })
      if (result.correct) record(hintOn ? 'found-with-hint' : 'found')
    } catch (err) {
      if (ctrl.signal.aborted || (err as Error).name === 'AbortError') return true
      setPhase({ kind: 'error', message: (err as Error).message || 'The engine stopped.' })
    }
    return true
  }

  const onMove = (from: string, to: string) => {
    if (needsPromotion(fenBefore, from, to)) {
      setPhase({ kind: 'promote', from, to })
      return false
    }
    void attempt(from, to)
    return true
  }

  const showAnswer = () => {
    if (!target?.before.bestMove || !bestSan) return
    abort.current?.abort()
    sound(bestSan)
    record('shown')
    setPhase({ kind: 'shown' })
  }

  const next = () => {
    if (target && !outcomes[target.id]) record('skipped')
    goTo(index + 1)
  }

  // ----- End of a practice session -----
  if (finished) {
    const session = targets.slice(sessionStart, sessionEnd)
    const score = practiceScore(session.map((t) => outcomes[t.id]))
    const more = targets.length - sessionEnd
    return (
      <div className="trainer">
        <TrainerHeader title={title} backLabel={backLabel} onBack={() => onExit(targets[sessionEnd - 1] ?? null)} />
        <section className="card trainer__summary" aria-live="polite">
          <p className="label">Practice done</p>
          <p className="trainer__score">
            {score.found} of {score.total} found
          </p>
          {score.withHint > 0 && <p className="muted">{score.withHint} with a hint.</p>}
          <ul className="trainer__results">
            {session.map((t, i) => {
              const o = outcomes[t.id]
              return (
                <li key={t.id}>
                  <button className="trainer__result" onClick={() => goTo(sessionStart + i)}>
                    <ClassIcon type={t.played.classification} />
                    <span className="trainer__result-move">
                      {t.played.label}
                      {context?.(t) && <span className="muted"> · {context(t)}</span>}
                    </span>
                    <span className={`trainer__outcome trainer__outcome--${o === 'found' || o === 'found-with-hint' ? 'found' : 'missed'}`}>
                      {o === 'found' ? 'Found' : o === 'found-with-hint' ? 'Found with hint' : o === 'shown' ? 'Answer shown' : 'Skipped'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="trainer__actions">
            {more > 0 && (
              <button
                className="primary"
                onClick={() => {
                  setSessionStart(sessionEnd)
                  goTo(sessionEnd)
                }}
              >
                Next {Math.min(more, sessionSize)}
              </button>
            )}
            <button
              className={more > 0 ? '' : 'primary'}
              onClick={() => {
                setOutcomes((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !session.some((t) => t.id === id))))
                goTo(sessionStart)
              }}
            >
              Practise again
            </button>
            <button onClick={() => onExit(targets[sessionEnd - 1] ?? null)}>{backLabel}</button>
          </div>
        </section>
      </div>
    )
  }

  if (!target) return null

  // ----- One position -----
  const result = phase.kind === 'result' ? phase.result : null
  const shownFen =
    phase.kind === 'checking' ? phase.fen : result ? result.move.fenAfter : phase.kind === 'shown' ? fenAfterBest(fenBefore, target.before.bestMove) : fenBefore
  const lastMove = phase.kind === 'checking' ? phase.uci : result ? result.move.uci : null
  const badge = result
    ? { square: result.move.to, type: result.classification }
    : phase.kind === 'shown' && target.before.bestMove
      ? { square: parseUci(target.before.bestMove).to, type: 'best' as const }
      : null
  const canPlay = phase.kind === 'play' || phase.kind === 'error'
  const done = result?.correct || phase.kind === 'shown'
  const where = context?.(target)

  return (
    <div className="trainer">
      <TrainerHeader
        title={title}
        backLabel={backLabel}
        onBack={() => onExit(target)}
        progress={mode === 'practice' ? `${index - sessionStart + 1} of ${sessionEnd - sessionStart}` : undefined}
      />
      <main className="trainer__layout">
        <section className="trainer__board" aria-label="Board">
          <PlayableBoard
            fen={shownFen}
            orientation={orientation}
            enabled={canPlay}
            onMove={onMove}
            lastMove={lastMove ?? (phase.kind === 'shown' ? target.before.bestMove : null)}
            arrow={phase.kind === 'shown' ? target.before.bestMove : null}
            hint={hintOn && canPlay ? hintSquare(target) : null}
            badge={badge}
          />
        </section>

        <section className="card trainer__panel" aria-live="polite">
          <div className="trainer__prompt">
            <ClassIcon type={target.played.classification} size="md" />
            <p>
              <b>{target.played.label}</b> was {article(target.played.classification)}{' '}
              <span style={{ color: `var(--class-${target.played.classification})` }}>{CLASSIFICATION_LABEL[target.played.classification].toLowerCase()}</span>.{' '}
              {done ? '' : `Find a better move for ${side}.`}
            </p>
          </div>
          {where && (
            <p className="trainer__context muted">
              {where}
              {onOpenGame && (
                <>
                  {' · '}
                  <button className="trainer__link" onClick={() => onOpenGame(target)}>
                    Open game
                  </button>
                </>
              )}
            </p>
          )}

          <div className="trainer__feedback">
            {phase.kind === 'play' && <p className="muted">{hintOn ? 'Hint: move the piece on the ringed square.' : 'Drag a piece, or tap it and then a square.'}</p>}
            {phase.kind === 'promote' && (
              <div className="trainer__promote" role="group" aria-label="Promote to">
                <span>Promote to</span>
                {PROMOTIONS.map(([p, name]) => (
                  <button key={p} onClick={() => void attempt(phase.from, phase.to, p)}>
                    {name}
                  </button>
                ))}
                <button onClick={reset}>Cancel</button>
              </div>
            )}
            {phase.kind === 'checking' && (
              <p className="trainer__checking">
                <span className="review__refining-dot" aria-hidden="true" /> Checking {phase.san} at depth {target.depth}…
              </p>
            )}
            {result && (
              <div className={`trainer__verdict ${result.correct ? 'is-right' : 'is-wrong'}`}>
                <ClassIcon type={result.classification} size="md" />
                <div>
                  <p>
                    <b>{result.move.san}</b> {VERDICT[result.classification]}
                    {result.correct ? '. Well found!' : result.isPlayed ? ': the move from the game.' : '. Still not good enough.'}
                  </p>
                  <p className="muted">
                    {result.correct
                      ? result.isEngineBest
                        ? 'That’s the engine’s top choice.'
                        : bestSan
                          ? `The engine’s top choice was ${bestSan}.`
                          : ''
                      : 'Try again, or ask for a hint.'}{' '}
                    Win chance {result.facts.winBefore.toFixed(0)}% → {result.facts.winAfter.toFixed(0)}%.
                  </p>
                </div>
              </div>
            )}
            {phase.kind === 'shown' && (
              <div className="trainer__verdict is-shown">
                <ClassIcon type="best" size="md" />
                <p>
                  The engine’s best move was <b>{bestSan}</b>.
                </p>
              </div>
            )}
            {phase.kind === 'error' && <p className="error">Couldn’t check that move ({phase.message}). Try again.</p>}
          </div>

          <div className="trainer__actions">
            {result && !result.correct && (
              <button className="primary" onClick={reset}>
                Try again
              </button>
            )}
            {!done && (
              <>
                <button onClick={() => setHintOn(true)} disabled={hintOn || !hintSquare(target) || phase.kind === 'checking'}>
                  Hint
                </button>
                <button onClick={showAnswer} disabled={!bestSan || phase.kind === 'checking'}>
                  Show answer
                </button>
              </>
            )}
            {done && mode === 'single' && <button onClick={reset}>Try another move</button>}
            {mode === 'practice' ? (
              <button className={done ? 'primary' : ''} onClick={next}>
                {done ? 'Next' : 'Skip'}
                <NextIcon />
              </button>
            ) : (
              done && (
                <button className="primary" onClick={() => onExit(target)}>
                  {backLabel}
                </button>
              )
            )}
          </div>
          <p className="trainer__note muted">
            Checked with the review’s engine and depth ({target.depth}). Best, Excellent and Good count as found.
          </p>
        </section>
      </main>
    </div>
  )
}

function TrainerHeader({ title, backLabel, onBack, progress }: { title: string; backLabel: string; onBack: () => void; progress?: string }) {
  return (
    <header className="trainer__top">
      <button className="trainer__back" onClick={onBack} aria-label={backLabel}>
        <BackIcon />
        <span className="trainer__back-label">{backLabel}</span>
      </button>
      <h1 className="trainer__title">{title}</h1>
      {progress && <span className="trainer__progress muted">{progress}</span>}
    </header>
  )
}

function article(c: Classification): string {
  return c === 'inaccuracy' ? 'an' : 'a'
}

/** The position after the engine's best move (the answer). */
function fenAfterBest(fen: string, best: string | null): string {
  if (!best) return fen
  try {
    const board = new Chess(fen)
    board.move(parseUci(best))
    return board.fen()
  } catch {
    return fen
  }
}
