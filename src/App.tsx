import { useEffect, useState } from 'react'
import type { GameSummary } from './sources/types'
import { useAnalysis, warmUp } from './ui/hooks/useAnalysis'
import { AnalyzingScreen } from './ui/screens/AnalyzingScreen'
import { ImportScreen } from './ui/screens/ImportScreen'
import { ReviewScreen } from './ui/screens/ReviewScreen'
import { loadSettings, saveSettings, type Settings } from './ui/settings'
import './ui/styles/app.css'

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [selected, setSelected] = useState<{ game: GameSummary; username?: string } | null>(null)
  const { state, start, cancel, reset, focus } = useAnalysis()

  // Start the engines while the user picks a game.
  useEffect(() => {
    void warmUp(settings)
  }, [settings.strength]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateSettings = (s: Settings) => {
    setSettings(s)
    saveSettings(s)
  }

  const pick = (game: GameSummary, username?: string) => {
    setSelected({ game, username })
    void start(game, settings)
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
        onBack={() => {
          reset()
          setSelected(null)
        }}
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

  return (
    <ImportScreen
      settings={settings}
      onSettings={updateSettings}
      onPick={pick}
      error={state.status === 'error' ? state.message : null}
    />
  )
}
