import { useCallback, useRef, useState } from 'react'
import { parseGame } from '../../core/chess/pgn'
import { loadOpeningBook } from '../../core/openings/book'
import { buildReview, type GameReview } from '../../core/review/buildReview'
import { finalPassOrder, progressiveReview } from '../../core/review/progressive'
import type { Score } from '../../core/eval/score'
import type { ParsedGame } from '../../core/types'
import { analysePosition, analyzeGame, QUICK_DEPTH, startAnalysis, type PositionEval } from '../../engine/analyzeGame'
import { chooseEngine, createEnginePool, prepareEngine, type EngineChoice, type EngineStrength } from '../../engine/browserEngine'
import type { Engine } from '../../engine/types'
import type { GameSummary } from '../../sources/types'
import { browserStore, loadSavedEvals, saveEvals } from '../reviewCache'
import { recordStore } from '../stats/statsCache'
import type { Settings } from '../settings'

/** Rebuild the live review at most this often while the final pass runs. */
const LIVE_UPDATE_MS = 400

export type AnalysisState =
  | { status: 'idle' }
  | { status: 'loading-engine'; engine: string; percent: number | null }
  | { status: 'running'; engine: string; done: number; total: number }
  | {
      status: 'done'
      review: GameReview
      engine: string
      settings: Settings
      /** Final pass still running (the review is provisional), or null when finished. */
      refining: { done: number; total: number } | null
      /** The final pass failed; the quick results are still shown. */
      refineError?: string
      fromCache?: boolean
    }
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

/**
 * Starts the engines and loads the opening book while the user is still
 * picking a game, so neither delays the review. Lite engine only: the full
 * network is a 99 MB download that should only start when asked for.
 */
export async function warmUp(settings: Settings): Promise<void> {
  void loadOpeningBook().catch(() => null)
  const choice = chooseEngine(settings.strength)
  if (choice.wasmUrl) return
  try {
    const url = await prepareEngine(choice, () => {})
    await Promise.all(getEngines(choice, url).map((e) => e.init()))
  } catch {
    dropEngines() // the real start will report the problem
  }
}

/**
 * The shared engine pool, started if needed (My stats analyses on it). Only
 * one analysis may use the pool at a time: the app pauses My stats while a
 * review runs.
 */
export async function analysisEngines(strength: EngineStrength): Promise<{ engines: Engine[]; label: string }> {
  const choice = chooseEngine(strength)
  const url = await prepareEngine(choice, () => {})
  return { engines: getEngines(choice, url), label: choice.label }
}

/** A separate engine for checking retries, so it never waits for a running analysis. */
let retryEngine: { key: string; engine: Engine } | null = null

/**
 * Evaluates the position after a retry attempt: one line, to the given
 * depth, with the same engine build and search method as the review.
 */
export async function evaluateAfter(strength: EngineStrength, branch: ParsedGame, index: number, depth: number, signal?: AbortSignal): Promise<Score> {
  const choice = { ...chooseEngine(strength), workers: 1 }
  const url = await prepareEngine(choice, () => {})
  if (retryEngine?.key !== url) {
    retryEngine?.engine.dispose()
    retryEngine = { key: url, engine: createEnginePool(choice, url)[0] }
  }
  const { engine } = retryEngine
  try {
    await engine.init()
    return (await analysePosition(branch, index, engine, { depth, secondLine: 'none', signal })).score
  } catch (err) {
    if ((err as Error).name !== 'AbortError' && retryEngine?.engine === engine) {
      engine.dispose()
      retryEngine = null
    }
    throw err
  }
}

/** Deletes every saved review (and My stats' game summaries built from them). */
export async function clearSavedReviews(): Promise<void> {
  await Promise.all([browserStore().clear(), recordStore().clear()])
}

export function useAnalysis() {
  const [state, setState] = useState<AnalysisState>({ status: 'idle' })
  const abortRef = useRef<AbortController | null>(null)
  const focusRef = useRef<((ply: number) => void) | null>(null)

  const start = useCallback(async (summary: GameSummary, settings: Settings) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    focusRef.current = null
    const current = () => abortRef.current === ctrl && !ctrl.signal.aborted
    const set = (s: AnalysisState) => {
      if (current()) setState(s)
    }
    let shownQuick = false
    let label = ''
    try {
      const game = parseGame(summary.pgn)
      const choice = chooseEngine(settings.strength)
      label = choice.label
      const bookPromise = loadOpeningBook().catch(() => null)
      const store = browserStore()

      const saved = await loadSavedEvals(store, game, settings)
      if (saved) {
        set({ status: 'done', review: buildReview(game, saved, await bookPromise), engine: label, settings, refining: null, fromCache: true })
        return
      }

      set({ status: 'loading-engine', engine: label, percent: null })
      const scriptUrl = await prepareEngine(choice, (percent) => set({ status: 'loading-engine', engine: label, percent }))
      const engines = getEngines(choice, scriptUrl)
      const total = game.positions.length

      // 1. Quick pass: a complete but rougher review within a couple of seconds.
      let quick: GameReview | null = null
      const book = await bookPromise
      if (settings.depth > QUICK_DEPTH) {
        // A quick pass saved earlier (e.g. by My stats) is what searching again would give.
        let quickEvals = await loadSavedEvals(store, game, settings, 'quick')
        if (!quickEvals) {
          quickEvals = await analyzeGame(game, engines, {
            depth: QUICK_DEPTH,
            secondLine: 'none',
            signal: ctrl.signal,
            onProgress: (done) => set({ status: 'running', engine: label, done, total }),
          })
          void saveEvals(store, game, settings, quickEvals, 'quick')
        }
        quick = buildReview(game, quickEvals, book)
        set({ status: 'done', review: progressiveReview(game, quick, [], book), engine: label, settings, refining: { done: 0, total } })
        shownQuick = true
      }

      // 2. Final pass at the chosen depth, replacing the quick results as it goes.
      const finals: (PositionEval | undefined)[] = new Array(total)
      let finished = 0
      let timer: ReturnType<typeof setTimeout> | null = null
      let lastUpdate = 0
      const publish = () => {
        timer = null
        lastUpdate = Date.now()
        if (quick) {
          set({ status: 'done', review: progressiveReview(game, quick, finals, book), engine: label, settings, refining: { done: finished, total } })
        }
      }
      const run = startAnalysis(game, engines, {
        depth: settings.depth,
        secondLine: 'targeted', // one line + a second-best search only where the classifier needs it (validation/REPORT.md)
        hedge: true,
        order: quick ? finalPassOrder(quick) : undefined,
        signal: ctrl.signal,
        onPosition: (e) => {
          finals[e.index] = e
          finished++
          if (!quick) set({ status: 'running', engine: label, done: finished, total })
          else timer ??= setTimeout(publish, Math.max(0, LIVE_UPDATE_MS - (Date.now() - lastUpdate)))
        },
      })
      // The move being looked at, and the next few, go to the front of the queue.
      focusRef.current = (ply) => run.prioritize([ply - 1, ply, ply + 1, ply + 2].filter((i) => i >= 0 && i < total))
      const evals = await run.done.finally(() => timer != null && clearTimeout(timer))
      set({ status: 'done', review: buildReview(game, evals, book), engine: label, settings, refining: null })
      void saveEvals(store, game, settings, evals)
    } catch (err) {
      if (!current()) return // cancelled or replaced by another game
      if ((err as Error).name === 'AbortError') {
        setState({ status: 'idle' })
        return
      }
      dropEngines() // a crashed or half-loaded engine can't be trusted for the next game
      const message = (err as Error).message || 'Analysis failed.'
      if (shownQuick) {
        setState((s) => (s.status === 'done' ? { ...s, refining: null, refineError: message } : { status: 'error', message }))
      } else {
        setState({ status: 'error', message })
      }
    } finally {
      if (abortRef.current === ctrl) focusRef.current = null
    }
  }, [])

  const cancel = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setState({ status: 'idle' })
  }, [])

  /** The user moved to this ply: analyse it (and what follows) next. */
  const focus = useCallback((ply: number) => focusRef.current?.(ply), [])

  return { state, start, cancel, reset: cancel, focus }
}
