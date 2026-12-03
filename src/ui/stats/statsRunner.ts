/**
 * Runs "My stats": fetches the player's recent games, reviews each one, and
 * keeps the results while the user moves between screens.
 *
 * Speed: each game gets the review's quick pass (depth 12, one line), which
 * is a few seconds per game on a phone instead of about a minute. Saved
 * analyses are used first (a finished review at the user's depth, else a
 * saved quick pass), and new quick passes are saved. A short summary of each
 * game is saved too, so a second visit doesn't label every game again. All
 * positions of all games share one engine queue, newest games first, so no
 * engine sits idle at the end of each game; results appear as each game
 * finishes.
 */
import { parseGame } from '../../core/chess/pgn'
import { loadOpeningBook } from '../../core/openings/book'
import { buildReview, type PositionEvalInput } from '../../core/review/buildReview'
import { targetFromEvals, type RetryTarget } from '../../core/retry/retry'
import { computeStats, normalizeTimeClass, toStatsGame, type Stats, type StatsGame, type TimeClass } from '../../core/stats/aggregate'
import { isError } from '../../core/stats/mistakeTypes'
import type { ParsedGame } from '../../core/types'
import { analysePosition, QUICK_DEPTH, type PositionEval } from '../../engine/analyzeGame'
import { PoolRun } from '../../engine/pool'
import { fetchChessComGames } from '../../sources/chesscom'
import { fetchLichessGames } from '../../sources/lichess'
import type { GameSummary } from '../../sources/types'
import { analysisEngines } from '../hooks/useAnalysis'
import { browserStore, loadSavedEvals, reviewCacheKey, saveEvals } from '../reviewCache'
import { DEFAULT_SETTINGS, loadSettings, type Settings } from '../settings'
import { recordStore, statsRecordKey } from './statsCache'

export type StatsSource = 'chesscom' | 'lichess'
export const GAME_COUNTS = [25, 50, 100] as const
export type GameCount = (typeof GAME_COUNTS)[number]

export interface StatsQuery {
  source: StatsSource
  username: string
  count: GameCount
  timeClass: TimeClass | 'all'
  color: 'both' | 'white' | 'black'
}

/** Games shorter than this many half-moves are left out (abandoned or instant resignations). */
export const MIN_PLIES = 12

/** Stats always use the Lite engine: fast to start, 4–6 engines in parallel. */
const QUICK_SETTINGS: Settings = { depth: QUICK_DEPTH, strength: 'lite' }

export interface StatsEntry {
  summary: GameSummary
  stats: StatsGame
  /** 'full': a finished review saved earlier; 'quick': the quick pass. */
  quality: 'full' | 'quick'
  depth: number
  strength: Settings['strength']
  /** Where the evals are saved (for practice). */
  evalsKey: string
}

export interface StatsState {
  status: 'idle' | 'fetching' | 'analysing' | 'paused' | 'done' | 'error'
  query: StatsQuery | null
  /** Games included, newest first. */
  games: GameSummary[]
  entries: StatsEntry[]
  /** Games finished (from saves or analysed) out of `total`. */
  done: number
  total: number
  fromSaved: number
  /** Left out: too short, unfinished, or the player isn't in them. */
  skipped: number
  /** Time spent analysing new games, and how many. */
  analysis: { ms: number; games: number } | null
  stats: Stats | null
  error: string | null
}

const IDLE: StatsState = { status: 'idle', query: null, games: [], entries: [], done: 0, total: 0, fromSaved: 0, skipped: 0, analysis: null, stats: null, error: null }

let state: StatsState = IDLE
const listeners = new Set<() => void>()
let controller: AbortController | null = null

export function getStatsState(): StatsState {
  return state
}

export function subscribeStats(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function update(patch: Partial<StatsState>): void {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
}

const QUERY_KEY = 'cherry.stats.v1'

export function loadLastQuery(): StatsQuery | null {
  try {
    const q = JSON.parse(localStorage.getItem(QUERY_KEY) ?? 'null') as StatsQuery | null
    return q && typeof q.username === 'string' ? q : null
  } catch {
    return null
  }
}

function saveQuery(q: StatsQuery): void {
  try {
    localStorage.setItem(QUERY_KEY, JSON.stringify(q))
  } catch {
    /* private mode: just not remembered */
  }
}

const sameQuery = (a: StatsQuery | null, b: StatsQuery) =>
  a != null && a.source === b.source && a.username.toLowerCase() === b.username.toLowerCase() && a.count === b.count && a.timeClass === b.timeClass && a.color === b.color

/** Lichess perfType values for a time class. */
const LICHESS_PERF: Record<TimeClass, string> = {
  bullet: 'ultraBullet,bullet',
  blitz: 'blitz',
  rapid: 'rapid',
  classical: 'classical',
  daily: 'correspondence',
}

export async function fetchStatsGames(q: StatsQuery, signal?: AbortSignal): Promise<GameSummary[]> {
  const me = q.username.trim().toLowerCase()
  const colorOk = (g: GameSummary) =>
    q.color === 'both' || (q.color === 'white' ? g.white.name.toLowerCase() === me : g.black.name.toLowerCase() === me)
  const keep = (g: GameSummary) => g.supported && (q.timeClass === 'all' || normalizeTimeClass(g.speed) === q.timeClass) && colorOk(g)
  const games =
    q.source === 'chesscom'
      ? await fetchChessComGames(q.username, q.count, { signal }, { filter: keep, maxMonths: 24 })
      : await fetchLichessGames(q.username, q.count, { signal }, {
          clocks: true,
          color: q.color === 'both' ? undefined : q.color,
          perfType: q.timeClass === 'all' ? undefined : LICHESS_PERF[q.timeClass],
        })
  return games.filter(keep).slice(0, q.count)
}

/** Evals of games analysed in this session, by game id (practice needs them). */
const sessionEvals = new Map<string, PositionEvalInput[]>()

/** Starts (or resumes) the stats for a query. Games already done are kept. */
export async function runStats(query: StatsQuery): Promise<void> {
  controller?.abort()
  const ctrl = new AbortController()
  controller = ctrl
  const live = () => controller === ctrl && !ctrl.signal.aborted
  saveQuery(query)
  const resume = sameQuery(state.query, query) && state.games.length > 0
  const kept = resume ? state.entries : []
  update({
    status: resume ? 'analysing' : 'fetching',
    query,
    error: null,
    ...(resume ? {} : { games: [], entries: [], done: 0, total: 0, fromSaved: 0, skipped: 0, analysis: null, stats: null }),
  })

  try {
    const games = resume ? state.games : await fetchStatsGames(query, ctrl.signal)
    if (!live()) return
    if (games.length === 0) {
      update({ status: 'done', games, total: 0, stats: computeStats([]) })
      return
    }
    update({ status: 'analysing', games, total: games.length })
    const book = await loadOpeningBook().catch(() => null)
    const store = browserStore()
    const records = recordStore()
    const userSettings = loadSettings()
    const fullCandidates: Settings[] = [userSettings]
    if (userSettings.depth !== DEFAULT_SETTINGS.depth || userSettings.strength !== DEFAULT_SETTINGS.strength) fullCandidates.push(DEFAULT_SETTINGS)
    const entries = new Map(kept.map((e) => [e.summary.id, e]))
    const skippedIds = new Set<string>()
    let fromSaved = resume ? state.fromSaved : 0
    let lastPublish = 0

    const publish = (force = false) => {
      if (!live()) return
      const now = Date.now()
      if (!force && now - lastPublish < 300) return
      lastPublish = now
      const list = games.flatMap((g) => entries.get(g.id) ?? [])
      update({ entries: list, done: list.length + skippedIds.size, fromSaved, skipped: skippedIds.size, stats: computeStats(list.map((e) => e.stats)) })
    }
    const recordKey = (summary: GameSummary) => statsRecordKey(query.username, summary.id)
    const skip = (summary: GameSummary) => {
      skippedIds.add(summary.id)
      void records.put({ key: recordKey(summary), stats: null, quality: 'quick', settings: QUICK_SETTINGS, evalsKey: '', upgradeKeys: [], savedAt: Date.now() })
    }
    // Labels the game with the review's own logic, and saves a summary of it.
    const add = (summary: GameSummary, game: ParsedGame, evals: PositionEvalInput[], quality: StatsEntry['quality'], settings: Settings) => {
      const review = buildReview(game, evals, book)
      const stats = toStatsGame(summary, review, query.username)
      if (!stats) return skip(summary)
      const evalsKey = reviewCacheKey(game, settings, quality === 'quick' ? 'quick' : 'final')
      entries.set(summary.id, { summary, stats, quality, depth: settings.depth, strength: settings.strength, evalsKey })
      sessionEvals.set(summary.id, evals)
      const upgradeKeys = quality === 'quick' ? fullCandidates.map((s) => reviewCacheKey(game, s)) : []
      void records.put({ key: recordKey(summary), stats, quality, settings, evalsKey, upgradeKeys, savedAt: Date.now() })
    }

    // 1. Summaries saved on an earlier visit (unless a finished review was saved since).
    const saved = await Promise.all(games.map((g) => (entries.has(g.id) ? null : records.get(recordKey(g)))))
    if (!live()) return
    const upgraded = await Promise.all(
      saved.map(async (r) =>
        r?.stats && r.upgradeKeys.length ? (await Promise.all(r.upgradeKeys.map((k) => store.get(k).catch(() => null)))).some(Boolean) : false,
      ),
    )
    const todo: GameSummary[] = []
    games.forEach((summary, i) => {
      const r = saved[i]
      if (entries.has(summary.id)) return
      if (r && !r.stats) skippedIds.add(summary.id)
      else if (r?.stats && !upgraded[i]) {
        entries.set(summary.id, { summary, stats: r.stats, quality: r.quality, depth: r.settings.depth, strength: r.settings.strength, evalsKey: r.evalsKey })
        fromSaved++
      } else todo.push(summary)
    })
    publish(true)

    // 2. Saved analyses without a summary (e.g. games reviewed one by one), and games to leave out.
    const pending: { summary: GameSummary; game: ParsedGame }[] = []
    for (const summary of todo) {
      let game: ParsedGame
      try {
        game = parseGame(summary.pgn)
      } catch {
        skip(summary)
        continue
      }
      if (game.moves.length < MIN_PLIES || game.customStart) {
        skip(summary)
        continue
      }
      const found = await findSaved(game, fullCandidates)
      if (!live()) return
      if (found) {
        add(summary, game, found.evals, found.quality, found.settings)
        fromSaved++
        publish()
        await nextTick() // keep the page responsive while rebuilding
      } else {
        pending.push({ summary, game })
      }
    }
    publish(true)

    // 3. Quick pass for the rest, all positions on one queue, newest games first.
    if (pending.length > 0) {
      const started = performance.now()
      const { engines } = await analysisEngines('lite')
      await Promise.all(engines.map((e) => e.init()))
      if (!live()) return
      const results = pending.map((p) => new Array<PositionEval | undefined>(p.game.positions.length))
      const left = pending.map((p) => p.game.positions.length)
      const tasks = pending.flatMap((p, gi) =>
        p.game.positions.map((_, index) => ({
          id: gi * 10_000 + index,
          run: (engine: (typeof engines)[number], signal: AbortSignal) =>
            analysePosition(p.game, index, engine, { depth: QUICK_DEPTH, secondLine: 'none', signal }),
        })),
      )
      const run = new PoolRun(engines, tasks, {
        signal: ctrl.signal,
        hedge: true,
        onResult: (id, evaluation) => {
          const gi = Math.floor(id / 10_000)
          results[gi][evaluation.index] = evaluation
          if (--left[gi] > 0) return
          const { summary, game } = pending[gi]
          const evals = results[gi] as PositionEval[]
          void saveEvals(store, game, QUICK_SETTINGS, evals, 'quick')
          add(summary, game, evals, 'quick', QUICK_SETTINGS)
          publish()
        },
      })
      await run.done
      if (!live()) return
      update({ analysis: { ms: performance.now() - started, games: pending.length } })
    }
    publish(true)
    update({ status: 'done' })
  } catch (err) {
    if (!live()) return
    if ((err as Error).name === 'AbortError') return
    update({ status: 'error', error: (err as Error).message || 'Couldn’t load the games.' })
  } finally {
    if (controller === ctrl) controller = null
  }
}

/** A finished review at the user's depth (or the default one), else a saved quick pass. */
async function findSaved(
  game: ParsedGame,
  fullCandidates: Settings[],
): Promise<{ evals: PositionEvalInput[]; quality: StatsEntry['quality']; settings: Settings } | null> {
  const store = browserStore()
  for (const s of fullCandidates) {
    const evals = await loadSavedEvals(store, game, s)
    if (evals) return { evals, quality: 'full', settings: s }
  }
  const quick = await loadSavedEvals(store, game, QUICK_SETTINGS, 'quick')
  return quick ? { evals: quick, quality: 'quick', settings: QUICK_SETTINGS } : null
}

const nextTick = () => new Promise<void>((r) => setTimeout(r, 0))

/** Stops the analysis (e.g. while a single review needs the engines); runStats resumes it. */
export function pauseStats(): void {
  if (!controller) return
  controller.abort()
  controller = null
  if (state.status === 'analysing' || state.status === 'fetching') update({ status: state.games.length ? 'paused' : 'idle' })
}

/** Resumes a paused run. */
export function resumeStats(): void {
  if (state.status === 'paused' && state.query) void runStats(state.query)
}

/**
 * Every Mistake, Miss and Blunder of the player in the analysed games, newest
 * games first, as positions to retry (built from the saved evals).
 */
export async function statsPracticeTargets(entries: readonly StatsEntry[]): Promise<RetryTarget[]> {
  const book = await loadOpeningBook().catch(() => null)
  const store = browserStore()
  const targets: RetryTarget[] = []
  for (const e of entries) {
    const errors = e.stats.moves.filter((m) => isError(m.classification))
    if (errors.length === 0) continue
    let game: ParsedGame
    try {
      game = parseGame(e.summary.pgn)
    } catch {
      continue
    }
    const evals = sessionEvals.get(e.summary.id) ?? (await store.get(e.evalsKey).catch(() => null))
    if (!evals || evals.length !== game.positions.length) continue
    for (const m of errors) targets.push(targetFromEvals(game, evals, book, m.ply, m.classification, e.depth, e.summary.id))
    await nextTick()
  }
  return targets
}
