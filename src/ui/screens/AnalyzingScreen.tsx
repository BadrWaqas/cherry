import type { AnalysisState } from '../hooks/useAnalysis'
import type { GameSummary } from '../../sources/types'
import { CherryMark } from '../components/Logo'
import { ProgressBar } from '../components/ProgressBar'

type StepState = 'done' | 'current' | 'upcoming'

export function AnalyzingScreen({ state, game, onCancel }: { state: AnalysisState; game: GameSummary; onCancel: () => void }) {
  let value: number | null = null
  let label = 'Starting…'
  let engine = ''
  let steps: [StepState, StepState] = ['current', 'upcoming']
  if (state.status === 'loading-engine') {
    value = state.percent
    label = state.percent == null ? 'Loading engine…' : 'Downloading engine'
    engine = state.engine
  } else if (state.status === 'running') {
    value = state.total ? state.done / state.total : 0
    label = `Analysing position ${Math.min(state.done + 1, state.total)} of ${state.total}`
    engine = state.engine
    steps = ['done', 'current']
  }
  const step = (s: StepState, text: string) => (
    <li className={`loading__step is-${s}`} aria-current={s === 'current' ? 'step' : undefined}>
      <span className="loading__step-mark" aria-hidden="true" />
      <span>{text}</span>
      {s === 'done' && <span className="visually-hidden"> (done)</span>}
    </li>
  )
  return (
    <main className="loading">
      <div className="card loading__card">
        <CherryMark size={64} className="loading__mark" />
        <h1 className="loading__title">
          {game.white.name} <span className="muted">vs</span> {game.black.name}
        </h1>
        <ol className="loading__steps">
          {step(steps[0], 'Start the engine')}
          {step(steps[1], 'Quick review')}
          {step('upcoming', 'Full analysis, while you look through the game')}
        </ol>
        <ProgressBar value={value} label={label} />
        {engine && <p className="loading__engine muted">{engine}</p>}
        <button onClick={onCancel}>Cancel</button>
      </div>
    </main>
  )
}
