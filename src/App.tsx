import { lazy, Suspense, useEffect, useState } from 'react'
import type { GameSummary } from './sources/types'
import { useAnalysis, warmUp } from './ui/hooks/useAnalysis'
import { AnalyzingScreen } from './ui/screens/AnalyzingScreen'
import { ImportScreen } from './ui/screens/ImportScreen'
import { ReviewScreen } from './ui/screens/ReviewScreen'
import { loadSettings, saveSettings, type Settings } from './ui/settings'
import type { StatsSource } from './ui/stats/statsRunner'
import './ui/styles/app.css'

// Loaded on first use, so the review stays as quick to open as before.
const StatsScreen = lazy(() => import('./ui/screens/StatsScreen').then((m) => ({ default: m.StatsScreen })))

type Origin = 'home' | 'stats'

/** Pauses My stats (if it was ever opened), so a review gets the engines to itself. */
let statsOpened = false
function pauseStats(): void {
  if (statsOpened) void import('./ui/stats/statsRunner').then((m) => m.pauseStats())
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [screen, setScreen] = useState<Origin>('home')
  const [statsPrefill, setStatsPrefill] = useState<{ source: StatsSource; username: string } | null>(null)
  const [selected, setSelected] = useState<{ game: GameSummary; username?: string; ply?: number; from: Origin } | null>(null)
  const { state, start, cancel, reset, focus } = useAnalysis()

  // Start the engines while the user picks a game.
  useEffect(() => {
    void warmUp(settings)
  }, [settings.strength]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateSettings = (s: Settings) => {
    setSettings(s)
    saveSettings(s)
  }

  const pick = (game: GameSummary, username?: string, ply?: number) => {
    // One analysis at a time on the engines: My stats waits while a review runs.
    pauseStats()
    setSelected({ game, username, ply, from: screen })
    void start(game, settings)
  }

  const leave = () => {
    reset()
    setSelected(null)
  }

  if (selected && state.status === 'done') {
    return (
      <ReviewScreen
        key={selected.game.id}
        review={state.review}
        summary={selected.game}
        engine={state.engine}
        settings={state.settings}
        refining={state.refining}
        refineError={state.refineError}
        onFocus={focus}
        username={selected.username}
        initialPly={selected.ply}
        backLabel={selected.from === 'stats' ? 'My stats' : 'New game'}
        onBack={leave}
      />
    )
  }

  if (selected && (state.status === 'loading-engine' || state.status === 'running')) {
    return (
      <AnalyzingScreen
        state={state}
        game={selected.game}
        onCancel={() => {
          cancel()
          setSelected(null)
        }}
      />
    )
  }

  const error = state.status === 'error' ? state.message : null

  if (screen === 'stats') {
    return (
      <Suspense fallback={null}>
        <StatsScreen
        prefill={statsPrefill}
        error={error}
        onBack={() => {
          pauseStats()
          setScreen('home')
        }}
        onOpenGame={(game, ply, username) => pick(game, username, ply ?? undefined)}
        />
      </Suspense>
    )
  }

  return (
    <ImportScreen
      settings={settings}
      onSettings={updateSettings}
      onPick={(g, u) => pick(g, u)}
      onStats={(prefill) => {
        statsOpened = true
        setStatsPrefill(prefill)
        setScreen('stats')
      }}
      error={error}
    />
  )
}
