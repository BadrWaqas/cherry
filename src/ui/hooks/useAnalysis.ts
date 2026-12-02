import { useCallback, useRef, useState } from 'react'
import { parseGame } from '../../core/chess/pgn'
import { loadOpeningBook } from '../../core/openings/book'
import { buildReview, type GameReview } from '../../core/review/buildReview'
import { analyzeGame } from '../../engine/analyzeGame'
import { chooseEngine, createEnginePool, prepareEngine, type EngineChoice } from '../../engine/browserEngine'
import type { Engine } from '../../engine/types'
import type { GameSummary } from '../../sources/types'
import type { Settings } from '../settings'

export type AnalysisState =
  | { status: 'idle' }
  | { status: 'loading-engine'; engine: string; percent: number | null }
  | { status: 'running'; engine: string; done: number; total: number }
  | { status: 'done'; review: GameReview; engine: string; settings: Settings }
  | { status: 'error'; message: string }

/** Keeps the engine pool alive between games; replaced when the settings change. */
let cached: { key: string; engines: Engine[] } | null = null

function getEngines(choice: EngineChoice, scriptUrl: string): Engine[] {
  const key = `${scriptUrl}|${choice.workers}`
  if (cached?.key === key) return cached.engines
  dropEngines()
  cached = { key, engines: createEnginePool(choice, scriptUrl) }
  return cached.engines
}

function dropEngines(): void {
  cached?.engines.forEach((e) => e.dispose())
  cached = null
}

export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>({ status: 'idle' })
  const abortRef = useRef<AbortController | null>(null)

  const start = useCallback(async (summary: GameSummary, settings: Settings) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      const game = parseGame(summary.pgn)
      const choice = chooseEngine(settings.strength)
      const bookPromise = loadOpeningBook().catch(() => null)

      setState({ status: 'loading-engine', engine: choice.label, percent: null })
      const scriptUrl = await prepareEngine(choice, (percent) =>
        setState({ status: 'loading-engine', engine: choice.label, percent }),
      )
      const evals = await analyzeGame(game, getEngines(choice, scriptUrl), {
        depth: settings.depth,
        multiPv: 2,
        signal: ctrl.signal,
        onProgress: (done, total) => setState({ status: 'running', engine: choice.label, done, total }),
      })
      const review = buildReview(game, evals, await bookPromise)
      if (!ctrl.signal.aborted) setState({ status: 'done', review, engine: choice.label, settings })
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        // Engines may still be finishing a search; start clean next time.
        dropEngines()
        setState({ status: 'idle' })
        return
      }
      dropEngines() // a crashed or half-loaded engine can't be trusted for the next game
      setState({ status: 'error', message: (err as Error).message || 'Analysis failed.' })
    }
  }, [])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    setState({ status: 'idle' })
  }, [])

  const reset = useCallback(() => setState({ status: 'idle' }), [])

  return { state, start, cancel, reset }
}
