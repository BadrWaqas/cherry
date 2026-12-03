import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { Classification } from '../../core/classify/types'
import { CLASSIFICATION_LABEL } from '../../core/classify/types'
import { LOW_TIME_SHARE } from '../../core/stats/clock'
import { MIN_PRESSURE_MOVES, TIME_CLASSES, type Evidence, type OpeningRow, type Stats, type TimeClass } from '../../core/stats/aggregate'
import type { MistakeType } from '../../core/stats/mistakeTypes'
import { ENDGAME_PIECES, OPENING_MOVES, type Phase } from '../../core/stats/phase'
import type { RetryTarget } from '../../core/retry/retry'
import type { GameSummary } from '../../sources/types'
import { ClassIcon } from '../components/ClassIcon'
import { BackIcon, NextIcon, TargetIcon } from '../components/Icons'
import { CherryMark } from '../components/Logo'
import { ProgressBar } from '../components/ProgressBar'
import { Trainer } from '../components/Trainer'
import { TrendChart } from '../components/TrendChart'
import {
  GAME_COUNTS,
  getStatsState,
  loadLastQuery,
  MIN_PLIES,
  pauseStats,
  resumeStats,
  runStats,
  statsPracticeTargets,
  subscribeStats,
  type GameCount,
  type StatsEntry,
  type StatsQuery,
  type StatsSource,
} from '../stats/statsRunner'
import '../styles/stats.css'

interface Props {
  onBack: () => void
  /** Opens a game's review at a move (null: the start). */
  onOpenGame: (game: GameSummary, ply: number | null, username: string) => void
  /** Prefill from the home screen. */
  prefill?: { source: StatsSource; username: string } | null
  error?: string | null
}

interface Drill {
  title: string
  note?: string
  evidence: Evidence[]
}

/** The list that was open when a game was opened, shown again on the way back. */
let lastDrill: Drill | null = null

const TIME_LABEL: Record<TimeClass, string> = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', classical: 'Classical', daily: 'Daily' }
const PHASE_LABEL: Record<Phase, string> = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' }
const TYPE_TEXT: Record<MistakeType, [string, string]> = {
  'hanging-piece': ['Left a piece hanging', 'Your move let the opponent win a piece or more with a capture, and that capture was the engine’s best reply.'],
  'missed-capture': ['Missed a winning capture', 'The engine’s best move took a piece or more for free (after any recaptures), and you played something else.'],
  'missed-mate': ['Missed a forced mate', 'You had a forced mate and your move let it slip.'],
  'allowed-mate': ['Allowed a forced mate', 'After your move the opponent had a forced mate.'],
}

const pct = (x: number | null, digits = 1) => (x == null ? '—' : x.toFixed(digits))
const perGame = (x: number) => x.toFixed(x >= 10 ? 0 : 1)

export function StatsScreen({ onBack, onOpenGame, prefill, error }: Props) {
  const state = useSyncExternalStore(subscribeStats, getStatsState)
  const initial = state.query ?? loadLastQuery()
  const [source, setSource] = useState<StatsSource>(prefill?.source ?? initial?.source ?? 'chesscom')
  const [username, setUsername] = useState(prefill?.username ?? initial?.username ?? '')
  const [count, setCount] = useState<GameCount>(initial?.count ?? 50)
  const [timeClass, setTimeClass] = useState<StatsQuery['timeClass']>(initial?.timeClass ?? 'all')
  const [color, setColor] = useState<StatsQuery['color']>(initial?.color ?? 'both')
  const [drill, setDrillState] = useState<Drill | null>(lastDrill)
  const [practice, setPractice] = useState<RetryTarget[] | 'loading' | null>(null)
  const setDrill = (d: Drill | null) => {
    lastDrill = d
    setDrillState(d)
  }

  // Coming back from a review: carry on where the analysis stopped.
  useEffect(() => {
    resumeStats()
  }, [])

  const byId = useMemo(() => new Map(state.entries.map((e) => [e.summary.id, e])), [state.entries])
  const query = state.query
  const me = query?.username ?? username
  const open = (e: Evidence) => {
    const entry = byId.get(e.gameId)
    if (entry) onOpenGame(entry.summary, e.ply, me)
  }

  const submit = () => {
    setDrill(null)
    void runStats({ source, username: username.trim(), count, timeClass, color })
  }

  const startPractice = () => {
    setPractice('loading')
    statsPracticeTargets(state.entries).then(setPractice, () => setPractice(null))
  }

  if (Array.isArray(practice)) {
    const targets = practice
    const entryOf = (t: RetryTarget) => byId.get(t.gameId)
    return (
      <Trainer
        targets={targets}
        mode="practice"
        title="Practice my mistakes"
        backLabel="Back to stats"
        strengthOf={(t) => entryOf(t)?.strength ?? 'lite'}
        context={(t) => {
          const e = entryOf(t)
          return e ? gameLine(e) : null
        }}
        onOpenGame={(t) => {
          const e = entryOf(t)
          if (e) onOpenGame(e.summary, t.ply, me)
        }}
        onExit={() => setPractice(null)}
      />
    )
  }

  const busy = state.status === 'fetching' || state.status === 'analysing'
  const stats = state.stats
  const site = source === 'chesscom' ? 'Chess.com' : 'Lichess'
  const timeChoices = TIME_CLASSES.filter((t) => t !== 'classical' || source === 'lichess')

  return (
    <div className="stats">
      <header className="stats__top">
        <button className="stats__back" onClick={onBack} aria-label="Home">
          <BackIcon />
        </button>
        <CherryMark size={30} />
        <h1 className="stats__title">My stats</h1>
      </header>

      <form
        className="card stats__form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="segmented" role="radiogroup" aria-label="Site">
          {(['chesscom', 'lichess'] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={source === s} className="segmented__item" onClick={() => setSource(s)}>
              {s === 'chesscom' ? 'Chess.com' : 'Lichess'}
            </button>
          ))}
        </div>
        <label className="stats__field">
          <span>{site} username</span>
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Your username"
            enterKeyHint="go"
          />
        </label>
        <div className="stats__options">
          <fieldset className="stats__field">
            <legend>Recent games</legend>
            <div className="segmented" role="radiogroup" aria-label="Recent games">
              {GAME_COUNTS.map((n) => (
                <button key={n} type="button" role="radio" aria-checked={count === n} className="segmented__item" onClick={() => setCount(n)}>
                  {n}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="stats__field">
            <span>Time control</span>
            <select value={timeClass} onChange={(e) => setTimeClass(e.target.value as StatsQuery['timeClass'])}>
              <option value="all">All</option>
              {timeChoices.map((t) => (
                <option key={t} value={t}>
                  {TIME_LABEL[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="stats__field">
            <span>Colour</span>
            <select value={color} onChange={(e) => setColor(e.target.value as StatsQuery['color'])}>
              <option value="both">Both</option>
              <option value="white">White</option>
              <option value="black">Black</option>
            </select>
          </label>
        </div>
        <button className="primary stats__submit" type="submit" disabled={!username.trim() || state.status === 'fetching'}>
          Show my stats
        </button>
        <p className="stats__method muted">
          Quick pass for speed: Stockfish Lite at depth 12, one line, the same first pass a review shows. Finished reviews saved in this browser are used instead, and
          results are saved, so a second visit is instant.
        </p>
      </form>

      {(error || state.error) && (
        <p className="error stats__error" role="alert">
          {error ?? state.error}
        </p>
      )}

      {(busy || state.status === 'paused') && (
        <section className="card stats__progress" aria-live="polite">
          {state.status === 'fetching' ? (
            <ProgressBar value={null} label={`Finding ${query?.username ?? ''}’s games on ${query?.source === 'lichess' ? 'Lichess' : 'Chess.com'}…`} />
          ) : (
            <ProgressBar value={state.total ? state.done / state.total : 0} label={`${state.status === 'paused' ? 'Paused' : 'Analysing'}: ${state.done} of ${state.total} games`} />
          )}
          <div className="stats__progress-row">
            <span className="muted">Results below update as each game finishes.</span>
            {state.status === 'paused' ? (
              <button type="button" onClick={resumeStats}>
                Resume
              </button>
            ) : (
              state.status === 'analysing' && (
                <button type="button" onClick={pauseStats}>
                  Pause
                </button>
              )
            )}
          </div>
        </section>
      )}

      {stats && state.status !== 'fetching' && stats.games === 0 && !busy && (
        <p className="card stats__empty muted">No finished games of {MIN_PLIES / 2}+ moves matched. Try another time control or colour, or more games.</p>
      )}

      {stats && stats.games > 0 && (
        <>
          <Headline stats={stats} onDrill={setDrill} />
          {stats.errors > 0 && (
            <section className="card practice-prompt" aria-label="Practice">
              <div className="practice-prompt__text">
                <b>Practice my mistakes</b>
                <span className="muted">
                  {stats.errors} Mistake, Miss and Blunder position{stats.errors === 1 ? '' : 's'} from these games, newest first, 10 at a time.
                </span>
              </div>
              <button className="primary" onClick={startPractice} disabled={practice === 'loading'}>
                <TargetIcon />
                {practice === 'loading' ? 'Preparing…' : 'Practice'}
              </button>
            </section>
          )}
          <div className="stats__grid">
            <Openings stats={stats} onDrill={setDrill} />
            <Phases stats={stats} onDrill={setDrill} />
            <Trend stats={stats} byId={byId} onDrill={setDrill} onOpen={open} />
            <Pressure stats={stats} onDrill={setDrill} />
            <Patterns stats={stats} onDrill={setDrill} />
          </div>
          <p className="stats__footnote muted">
            {stats.games} game{stats.games === 1 ? '' : 's'}
            {state.fromSaved > 0 && `, ${state.fromSaved} from saved analyses`}
            {state.skipped > 0 && `; ${state.skipped} left out (under ${MIN_PLIES / 2} moves each, unfinished, or from a custom position)`}.
            {state.analysis && ` Analysed ${state.analysis.games} new game${state.analysis.games === 1 ? '' : 's'} in ${(state.analysis.ms / 1000).toFixed(0)} s on this device.`}{' '}
            Labels come from the quick pass, so a game’s full review (deeper search) can rate a move differently. Book moves aren’t counted in per-move rates.
          </p>
        </>
      )}

      {drill && <DrillSheet drill={drill} byId={byId} onClose={() => setDrill(null)} onOpen={open} />}
    </div>
  )
}

type DrillFn = (d: Drill) => void

function Section({ title, note, children, className = '' }: { title: string; note: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card stats__section ${className}`}>
      <h2>{title}</h2>
      <p className="stats__note muted">{note}</p>
      {children}
    </section>
  )
}

function Headline({ stats, onDrill }: { stats: Stats; onDrill: DrillFn }) {
  const { record } = stats
  const all = { title: 'All games', evidence: stats.evidence.all }
  return (
    <section className="stats__headline" aria-label="Summary">
      <button className="card stats__tile" onClick={() => onDrill(all)}>
        <span className="stats__tile-num">{stats.games}</span>
        <span className="label">Games</span>
      </button>
      <button className="card stats__tile" onClick={() => onDrill(all)}>
        <span className="stats__tile-num stats__tile-num--record">
          <span className="win">{record.win}</span>/<span>{record.draw}</span>/<span className="loss">{record.loss}</span>
        </span>
        <span className="label">Won / drawn / lost</span>
      </button>
      <button className="card stats__tile" onClick={() => onDrill(all)}>
        <span className="stats__tile-num">{pct(stats.accuracy)}</span>
        <span className="label">Average accuracy</span>
      </button>
      <button className="card stats__tile" onClick={() => onDrill({ title: 'Blunders', evidence: stats.evidence.blunders })}>
        <span className="stats__tile-num">{stats.blundersPerGame.toFixed(1)}</span>
        <span className="label">Blunders per game</span>
      </button>
    </section>
  )
}

function Openings({ stats, onDrill }: { stats: Stats; onDrill: DrillFn }) {
  const [chosen, setSide] = useState<'w' | 'b'>('w')
  // Results arrive game by game: show the other colour while the chosen one has none.
  const side = stats.openings[chosen].rows.length === 0 && stats.openings[chosen === 'w' ? 'b' : 'w'].rows.length > 0 ? (chosen === 'w' ? 'b' : 'w') : chosen
  const o = stats.openings[side]
  const shown = o.rows.slice(0, 8)
  return (
    <Section
      title="Openings"
      note={`Results and average accuracy by opening family. Best and worst: highest and lowest score among openings with ${stats.minOpeningGames}+ games, if above or below your overall score.`}
      className="stats__openings"
    >
      <div className="segmented segmented--small" role="radiogroup" aria-label="Colour">
        {(['w', 'b'] as const).map((c) => (
          <button key={c} type="button" role="radio" aria-checked={side === c} className="segmented__item" onClick={() => setSide(c)}>
            As {c === 'w' ? 'White' : 'Black'} ({stats.openings[c].rows.reduce((n, r) => n + r.games, 0)})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="muted">No games as {side === 'w' ? 'White' : 'Black'}.</p>
      ) : (
        <ul className="stats__rows">
          {shown.map((r) => (
            <li key={r.family}>
              <OpeningButton row={r} tag={r.family === o.best ? 'best' : r.family === o.worst ? 'worst' : null} onClick={() => onDrill({ title: `${r.family} as ${side === 'w' ? 'White' : 'Black'}`, evidence: r.evidence })} />
            </li>
          ))}
        </ul>
      )}
      {o.rows.length > shown.length && <p className="stats__note muted">{o.rows.length - shown.length} more openings with fewer games.</p>}
      {o.rows.length > 0 && !o.best && !o.worst && (
        <p className="stats__note muted">No clear best or worst yet (needs {stats.minOpeningGames}+ games in at least two openings, scoring above or below your average).</p>
      )}
    </Section>
  )
}

function OpeningButton({ row, tag, onClick }: { row: OpeningRow; tag: 'best' | 'worst' | null; onClick: () => void }) {
  const { win, draw, loss } = row.record
  return (
    <button className={`stats__row${tag ? ` is-${tag}` : ''}`} onClick={onClick}>
      <span className="stats__row-main">
        <span className="stats__row-name">
          {row.family}
          {tag && <span className={`stats__tag stats__tag--${tag}`}>{tag === 'best' ? 'Best' : 'Worst'}</span>}
        </span>
        <span className="stats__record-bar" aria-hidden="true">
          <i className="win" style={{ flexGrow: win }} />
          <i className="draw" style={{ flexGrow: draw }} />
          <i className="loss" style={{ flexGrow: loss }} />
        </span>
        <span className="muted stats__row-sub">
          {row.games} game{row.games === 1 ? '' : 's'} · {win}W {draw}D {loss}L · score {row.score.toFixed(0)}%
        </span>
      </span>
      <span className="stats__row-value">
        {pct(row.accuracy)}
        <span className="label">acc.</span>
      </span>
    </button>
  )
}

function Phases({ stats, onDrill }: { stats: Stats; onDrill: DrillFn }) {
  const max = Math.max(0.1, ...stats.phases.map((p) => p.inaccuracies + p.mistakes + p.blunders))
  return (
    <Section
      title="Where mistakes happen"
      note={`Per game that reached each phase. Opening: moves 1–${OPENING_MOVES}. Endgame: from when ${ENDGAME_PIECES} or fewer pieces are left, not counting kings and pawns. Middlegame: in between.`}
    >
      <ul className="stats__rows">
        {stats.phases.map((p) => (
          <li key={p.phase}>
            <button
              className="stats__row stats__row--phase"
              disabled={p.games === 0}
              onClick={() => onDrill({ title: `${PHASE_LABEL[p.phase]}: inaccuracies, mistakes and blunders`, evidence: p.evidence })}
            >
              <span className="stats__row-main">
                <span className="stats__row-name">
                  {PHASE_LABEL[p.phase]} <span className="muted stats__row-sub">reached in {p.games} game{p.games === 1 ? '' : 's'}</span>
                </span>
                <span className="stats__stack" aria-hidden="true">
                  <i style={{ width: `${(p.blunders / max) * 100}%`, background: 'var(--class-blunder)' }} />
                  <i style={{ width: `${(p.mistakes / max) * 100}%`, background: 'var(--class-mistake)' }} />
                  <i style={{ width: `${(p.inaccuracies / max) * 100}%`, background: 'var(--class-inaccuracy)' }} />
                </span>
                <span className="stats__phase-counts">
                  <Count type="blunder" value={p.blunders} label="blunders" />
                  <Count type="mistake" value={p.mistakes} label="mistakes & misses" />
                  <Count type="inaccuracy" value={p.inaccuracies} label="inaccuracies" />
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Count({ type, value, label }: { type: Classification; value: number; label: string }) {
  return (
    <span className="stats__count">
      <ClassIcon type={type} /> {value.toFixed(1)} <span className="muted">{label}</span>
    </span>
  )
}

function Trend({ stats, byId, onDrill, onOpen }: { stats: Stats; byId: Map<string, StatsEntry>; onDrill: DrillFn; onOpen: (e: Evidence) => void }) {
  const [selected, setSelected] = useState<number | null>(null)
  const point = selected != null ? stats.trend[selected] : null
  const entry = point ? byId.get(point.gameId) : null
  const maxAcc = 100
  return (
    <Section title="Accuracy over time" note={`Each dot is a game, oldest to newest (green won, red lost); the line is the average of the last ${stats.trendWindow}. Tap the chart to pick a game.`}>
      {stats.trend.length > 0 ? (
        <TrendChart points={stats.trend} window={stats.trendWindow} selected={selected} onSelect={setSelected} />
      ) : (
        <p className="muted">No accuracy yet.</p>
      )}
      {point && entry && (
        <button className="stats__row stats__picked" onClick={() => onOpen({ gameId: point.gameId, ply: null })}>
          <span className="stats__row-main">
            <span className="stats__row-name">{gameLine(entry)}</span>
            <span className="muted stats__row-sub">
              Accuracy {point.accuracy.toFixed(1)} · {stats.trendWindow}-game average {point.average.toFixed(1)} · open the review
            </span>
          </span>
          <NextIcon />
        </button>
      )}
      <h3 className="stats__subhead">By time control</h3>
      <ul className="stats__rows">
        {stats.timeClasses.map((t) => (
          <li key={t.timeClass}>
            <button className="stats__row" onClick={() => onDrill({ title: `${TIME_LABEL[t.timeClass]} games`, evidence: t.evidence })}>
              <span className="stats__row-main">
                <span className="stats__row-name">{TIME_LABEL[t.timeClass]}</span>
                <span className="stats__bar" aria-hidden="true">
                  <i style={{ width: `${((t.accuracy ?? 0) / maxAcc) * 100}%` }} />
                </span>
                <span className="muted stats__row-sub">
                  {t.games} game{t.games === 1 ? '' : 's'} · {t.record.win}W {t.record.draw}D {t.record.loss}L
                </span>
              </span>
              <span className="stats__row-value">
                {pct(t.accuracy)}
                <span className="label">acc.</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function Pressure({ stats, onDrill }: { stats: Stats; onDrill: DrillFn }) {
  const { low, normal, enough, games } = stats.pressure
  const share = `${Math.round(LOW_TIME_SHARE * 100)}%`
  const tile = (label: string, side: typeof low, title: string) => (
    <button className="card stats__tile stats__tile--pressure" disabled={side.moves === 0} onClick={() => onDrill({ title, evidence: side.evidence })}>
      <span className="label">{label}</span>
      <span className="stats__tile-num">{side.errorRate == null ? '—' : `${side.errorRate.toFixed(1)}%`}</span>
      <span className="muted stats__tile-sub">
        of {side.moves} moves were mistakes or blunders{side.accuracy != null ? ` · move accuracy ${side.accuracy.toFixed(0)}` : ''}
      </span>
    </button>
  )
  return (
    <Section
      title="Time pressure"
      note={`Low on time: under ${share} of your starting time when the move began (under 1 minute in a 10-minute game, 18 s in 3+2). From the clock times in the games; daily games aren’t included.`}
    >
      {games === 0 ? (
        <p className="muted">These games have no clock times.</p>
      ) : (
        <>
          <div className="stats__pair">
            {tile('Low on time', low, 'Mistakes and blunders when low on time')}
            {tile('Not low on time', normal, 'Mistakes and blunders when not low on time')}
          </div>
          <p className="stats__note muted">
            {enough
              ? low.errorRate != null && normal.errorRate != null && low.errorRate > normal.errorRate
                ? `You make ${(low.errorRate / Math.max(normal.errorRate, 0.1)).toFixed(1)}× as many mistakes when low on time.`
                : 'Low time doesn’t make you err more often in these games.'
              : `Not enough moves to compare yet (needs ${MIN_PRESSURE_MOVES}+ on each side). Mistakes and blunders = Mistake, Miss or Blunder.`}
          </p>
        </>
      )}
    </Section>
  )
}

function Patterns({ stats, onDrill }: { stats: Stats; onDrill: DrillFn }) {
  const rows = [...stats.mistakeTypes].sort((a, b) => b.count - a.count)
  return (
    <Section title="Common mistake types" note="Read from the engine’s moves and the position, only for moves rated Mistake, Miss or Blunder. Patterns that can’t be detected reliably are left out.">
      <ul className="stats__rows">
        {rows.map((r) => (
          <li key={r.type}>
            <button className="stats__row" disabled={r.count === 0} onClick={() => onDrill({ title: TYPE_TEXT[r.type][0], note: TYPE_TEXT[r.type][1], evidence: r.evidence })}>
              <span className="stats__row-main">
                <span className="stats__row-name">{TYPE_TEXT[r.type][0]}</span>
                <span className="muted stats__row-sub">{TYPE_TEXT[r.type][1]}</span>
              </span>
              <span className="stats__row-value">
                {r.count}
                <span className="label">
                  {r.games} game{r.games === 1 ? '' : 's'}
                </span>
              </span>
            </button>
          </li>
        ))}
        <li>
          <button className="stats__row" disabled={stats.otherErrors.length === 0} onClick={() => onDrill({ title: 'Mistakes with no simple pattern', evidence: stats.otherErrors })}>
            <span className="stats__row-main">
              <span className="stats__row-name">No simple pattern</span>
              <span className="muted stats__row-sub">Mistakes, Misses and Blunders that fit none of the above (positional or longer tactics).</span>
            </span>
            <span className="stats__row-value">{stats.otherErrors.length}</span>
          </button>
        </li>
      </ul>
      <p className="stats__note muted">{perGame(stats.errors / Math.max(1, stats.games))} Mistakes, Misses and Blunders per game in all.</p>
    </Section>
  )
}

function gameLine(e: StatsEntry): string {
  const outcome = e.stats.outcome === 'win' ? 'Won' : e.stats.outcome === 'loss' ? 'Lost' : 'Draw'
  const date = e.summary.endTime ? e.summary.endTime.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : null
  return [`vs ${e.stats.opponent}`, outcome, e.stats.timeClass && TIME_LABEL[e.stats.timeClass], date].filter(Boolean).join(' · ')
}

function DrillSheet({ drill, byId, onClose, onOpen }: { drill: Drill; byId: Map<string, StatsEntry>; onClose: () => void; onOpen: (e: Evidence) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const items = drill.evidence.filter((e) => byId.has(e.gameId))
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div className="sheet__backdrop" onClick={onClose} />
      <div className="sheet__panel card">
        <header className="sheet__top">
          <button className="sheet__close" onClick={onClose} aria-label="Close" autoFocus>
            <BackIcon />
          </button>
          <div>
            <h2 id="sheet-title">{drill.title}</h2>
            <p className="muted">
              {items.length} {items.some((e) => e.ply != null) ? 'move' : 'game'}
              {items.length === 1 ? '' : 's'} · tap one to open its review
            </p>
          </div>
        </header>
        {drill.note && <p className="sheet__note muted">{drill.note}</p>}
        <ul className="sheet__list">
          {items.map((e, i) => {
            const entry = byId.get(e.gameId)!
            const move = e.ply != null ? entry.stats.moves.find((m) => m.ply === e.ply) : null
            return (
              <li key={`${e.gameId}:${e.ply}:${i}`}>
                <button className="sheet__item" onClick={() => onOpen(e)}>
                  {move ? <ClassIcon type={move.classification} size="md" /> : <span className={`sheet__result sheet__result--${entry.stats.outcome}`}>{entry.stats.outcome === 'win' ? 'W' : entry.stats.outcome === 'loss' ? 'L' : 'D'}</span>}
                  <span className="sheet__text">
                    <b>{move ? `${move.label} · ${CLASSIFICATION_LABEL[move.classification]}` : (entry.stats.openingName ?? 'Game')}</b>
                    <span className="muted">
                      {gameLine(entry)}
                      {!move && entry.stats.accuracy != null && ` · accuracy ${entry.stats.accuracy.toFixed(1)}`}
                    </span>
                  </span>
                  <NextIcon />
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
