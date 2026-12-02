import type { AnalysisState } from '../hooks/useAnalysis'
import type { GameSummary } from '../../sources/types'
import { ProgressBar } from '../components/ProgressBar'

export function AnalyzingScreen({ state, game, onCancel }: { state: AnalysisState; game: GameSummary; onCancel: () => void }) {
  let value: number | null = null
  let label = 'Starting…'
  let engine = ''
  if (state.status === 'loading-engine') {
    value = state.percent
    label = state.percent == null ? 'Loading engine…' : 'Downloading engine'
    engine = state.engine
  } else if (state.status === 'running') {
    value = state.total ? state.done / state.total : 0
    label = `Analysing position ${Math.min(state.done + 1, state.total)} of ${state.total}`
    engine = state.engine
  }
  return (
    <main className="analyzing">
      <h2>
        {game.white.name} vs {game.black.name}
      </h2>
      <ProgressBar value={value} label={label} />
      {engine && <p className="muted">{engine}</p>}
      <button onClick={onCancel}>Cancel</button>
    </main>
  )
}
