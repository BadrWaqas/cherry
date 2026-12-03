/**
 * "My stats": turns many reviewed games into a few reliable numbers. Pure
 * functions over GameReview, so the same review logic decides every label.
 */
import type { Classification } from '../classify/types'
import type { GameReview } from '../review/buildReview'
import type { Color } from '../types'
import { lowTimeFlags } from './clock'
import { gamePhases, PHASES, type Phase } from './phase'
import { isError, MISTAKE_TYPES, mistakeTypes, type MistakeType } from './mistakeTypes'

export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily'
export const TIME_CLASSES: readonly TimeClass[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily']

/** Chess.com time_class / Lichess speed → one set of names. */
export function normalizeTimeClass(speed: string | null | undefined): TimeClass | null {
  switch (speed?.toLowerCase()) {
    case 'ultrabullet':
    case 'bullet':
      return 'bullet'
    case 'blitz':
      return 'blitz'
    case 'rapid':
      return 'rapid'
    case 'classical':
      return 'classical'
    case 'daily':
    case 'correspondence':
      return 'daily'
    default:
      return null
  }
}

export type Outcome = 'win' | 'draw' | 'loss'

export function outcomeFor(result: string, color: Color): Outcome | null {
  if (result === '1/2-1/2') return 'draw'
  if (result === '1-0') return color === 'w' ? 'win' : 'loss'
  if (result === '0-1') return color === 'b' ? 'win' : 'loss'
  return null
}

/** "Sicilian Defense: Najdorf Variation, English Attack" → "Sicilian Defense". */
export function openingFamily(name: string): string {
  return name.split(':')[0].trim()
}

/** One of the player's own moves, with what the stats need. */
export interface StatsMove {
  ply: number
  /** "23. Qxe5" / "23… Qxe5". */
  label: string
  classification: Classification
  accuracy: number
  isBook: boolean
  phase: Phase
  /** Low on time when the move began (null: no clock data). */
  lowTime: boolean | null
  types: MistakeType[]
}

/** One game from the player's point of view. */
export interface StatsGame {
  id: string
  color: Color
  opponent: string
  outcome: Outcome
  timeClass: TimeClass | null
  /** End time in ms since 1970, for ordering (null if unknown). */
  endTime: number | null
  family: string | null
  openingName: string | null
  /** The player's accuracy (Lichess method). */
  accuracy: number | null
  moves: StatsMove[]
}

export interface StatsGameInput {
  id: string
  /** "1-0", "0-1", "1/2-1/2". */
  result: string
  speed: string | null
  endTime: Date | null
  pgn: string
}

/**
 * The player's side of one reviewed game, or null if the player isn't in it
 * or the game has no result. `review.evals` supplies the engine's reply to
 * each move (for the hanging-piece pattern).
 */
export function toStatsGame(input: StatsGameInput, review: GameReview, username: string): StatsGame | null {
  const me = username.trim().toLowerCase()
  const { game } = review
  const color: Color | null = game.white.toLowerCase() === me ? 'w' : game.black.toLowerCase() === me ? 'b' : null
  if (!color) return null
  const outcome = outcomeFor(input.result, color)
  if (!outcome) return null
  const phases = gamePhases(game.moves)
  const lowTime = lowTimeFlags(input.pgn, game.headers.TimeControl, game.moves.length)
  const moves: StatsMove[] = []
  review.moves.forEach((m, i) => {
    if (m.move.color !== color) return
    moves.push({
      ply: m.ply,
      label: `${m.move.moveNumber}${m.move.color === 'w' ? '.' : '…'} ${m.move.san}`,
      classification: m.classification,
      accuracy: m.accuracy,
      isBook: m.isBook,
      phase: phases[i],
      lowTime: lowTime[i],
      types: mistakeTypes(m, review.evals[i + 1]?.bestMove ?? null),
    })
  })
  return {
    id: input.id,
    color,
    opponent: color === 'w' ? game.black : game.white,
    outcome,
    timeClass: normalizeTimeClass(input.speed),
    endTime: input.endTime ? input.endTime.getTime() : null,
    family: review.opening ? openingFamily(review.opening.name) : null,
    openingName: review.opening?.name ?? null,
    accuracy: color === 'w' ? review.accuracy.white : review.accuracy.black,
    moves,
  }
}

/** What a stat is made of: games (and, where it's about moves, the moves). */
export interface Evidence {
  gameId: string
  /** The move to open the review at (null: the start). */
  ply: number | null
  /** Shown in the list, e.g. "23. Qxe5 · Blunder". */
  note?: string
}

export interface Record3 {
  win: number
  draw: number
  loss: number
}

export interface OpeningRow {
  family: string
  games: number
  record: Record3
  /** Points per game, 0–100 (win 1, draw ½). */
  score: number
  accuracy: number | null
  evidence: Evidence[]
}

export interface OpeningStats {
  rows: OpeningRow[]
  best: string | null
  worst: string | null
}

export interface PhaseRow {
  phase: Phase
  /** Games in which the player made at least one move in this phase. */
  games: number
  moves: number
  /** Per game that reached the phase. */
  inaccuracies: number
  mistakes: number
  blunders: number
  evidence: Evidence[]
}

export interface TrendPoint {
  gameId: string
  accuracy: number
  /** Average of this and the previous games (window), for the trend line. */
  average: number
  outcome: Outcome
}

export interface TimeClassRow {
  timeClass: TimeClass
  games: number
  accuracy: number | null
  record: Record3
  evidence: Evidence[]
}

export interface PressureSide {
  moves: number
  errors: number
  /** Share of moves that were a Mistake, Miss or Blunder (0–100). */
  errorRate: number | null
  accuracy: number | null
  evidence: Evidence[]
}

export interface PressureStats {
  games: number
  low: PressureSide
  normal: PressureSide
  /** Enough moves on both sides to compare. */
  enough: boolean
}

export interface MistakeTypeRow {
  type: MistakeType
  count: number
  games: number
  evidence: Evidence[]
}

export interface Stats {
  games: number
  record: Record3
  accuracy: number | null
  blundersPerGame: number
  mistakesPerGame: number
  /** All Mistakes, Misses and Blunders. */
  errors: number
  openings: Record<Color, OpeningStats>
  phases: PhaseRow[]
  trend: TrendPoint[]
  trendWindow: number
  timeClasses: TimeClassRow[]
  pressure: PressureStats
  mistakeTypes: MistakeTypeRow[]
  /** Mistakes, Misses and Blunders that fit none of the patterns. */
  otherErrors: Evidence[]
  minOpeningGames: number
  evidence: { all: Evidence[]; blunders: Evidence[]; errors: Evidence[] }
}

/** An opening is ranked best or worst only with at least this many games. */
export function minOpeningGames(total: number): number {
  return Math.max(3, Math.round(total * 0.05))
}

/** Time pressure is compared only with at least this many moves on each side. */
export const MIN_PRESSURE_MOVES = 20

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const emptyRecord = (): Record3 => ({ win: 0, draw: 0, loss: 0 })
const scoreOf = (r: Record3) => {
  const n = r.win + r.draw + r.loss
  return n ? ((r.win + r.draw / 2) / n) * 100 : 0
}
const gameEvidence = (g: StatsGame): Evidence => ({ gameId: g.id, ply: null })
const moveEvidence = (g: StatsGame, m: StatsMove): Evidence => ({ gameId: g.id, ply: m.ply, note: m.label })

export function computeStats(input: readonly StatsGame[]): Stats {
  // Oldest first.
  const games = [...input].sort((a, b) => (a.endTime ?? 0) - (b.endTime ?? 0))
  const record = emptyRecord()
  for (const g of games) record[g.outcome]++
  const accuracies = games.flatMap((g) => (g.accuracy == null ? [] : [g.accuracy]))
  const count = (pred: (m: StatsMove) => boolean) => games.reduce((n, g) => n + g.moves.filter(pred).length, 0)
  const errorMoves = games.flatMap((g) => g.moves.filter((m) => isError(m.classification)).map((m) => moveEvidence(g, m)))
  const n = games.length

  const minGames = minOpeningGames(n)
  const openings = { w: openingStats(games.filter((g) => g.color === 'w'), minGames), b: openingStats(games.filter((g) => g.color === 'b'), minGames) }

  const phases: PhaseRow[] = PHASES.map((phase) => {
    let reached = 0
    let moves = 0
    const counts = { inaccuracies: 0, mistakes: 0, blunders: 0 }
    const evidence: Evidence[] = []
    for (const g of games) {
      const own = g.moves.filter((m) => m.phase === phase)
      if (own.length === 0) continue
      reached++
      moves += own.length
      for (const m of own) {
        const c = m.classification
        if (c === 'inaccuracy') counts.inaccuracies++
        else if (c === 'mistake' || c === 'miss') counts.mistakes++
        else if (c === 'blunder') counts.blunders++
        else continue
        evidence.push(moveEvidence(g, m))
      }
    }
    const per = (x: number) => (reached ? x / reached : 0)
    return { phase, games: reached, moves, inaccuracies: per(counts.inaccuracies), mistakes: per(counts.mistakes), blunders: per(counts.blunders), evidence }
  })

  const withAccuracy = games.filter((g) => g.accuracy != null)
  const trendWindow = withAccuracy.length >= 80 ? 10 : 5
  const trend: TrendPoint[] = withAccuracy.map((g, i) => {
    const window = withAccuracy.slice(Math.max(0, i - trendWindow + 1), i + 1).map((x) => x.accuracy!)
    return { gameId: g.id, accuracy: g.accuracy!, average: mean(window)!, outcome: g.outcome }
  })

  const timeClasses: TimeClassRow[] = []
  for (const tc of [...new Set(games.map((g) => g.timeClass))]) {
    if (!tc) continue
    const list = games.filter((g) => g.timeClass === tc)
    const r = emptyRecord()
    for (const g of list) r[g.outcome]++
    timeClasses.push({ timeClass: tc, games: list.length, accuracy: mean(list.flatMap((g) => (g.accuracy == null ? [] : [g.accuracy]))), record: r, evidence: list.map(gameEvidence) })
  }
  timeClasses.sort((a, b) => TIMECLASS_ORDER.indexOf(a.timeClass) - TIMECLASS_ORDER.indexOf(b.timeClass))

  const pressure = pressureStats(games)

  const typeRows: MistakeTypeRow[] = MISTAKE_TYPES.map((type) => {
    const evidence: Evidence[] = []
    const ids = new Set<string>()
    for (const g of games) for (const m of g.moves) if (m.types.includes(type)) {
      evidence.push(moveEvidence(g, m))
      ids.add(g.id)
    }
    return { type, count: evidence.length, games: ids.size, evidence }
  })
  const otherErrors = games.flatMap((g) => g.moves.filter((m) => isError(m.classification) && m.types.length === 0).map((m) => moveEvidence(g, m)))

  return {
    games: n,
    record,
    accuracy: mean(accuracies),
    blundersPerGame: n ? count((m) => m.classification === 'blunder') / n : 0,
    mistakesPerGame: n ? count((m) => m.classification === 'mistake' || m.classification === 'miss') / n : 0,
    errors: errorMoves.length,
    openings,
    phases,
    trend,
    trendWindow,
    timeClasses,
    pressure,
    mistakeTypes: typeRows,
    otherErrors,
    minOpeningGames: minGames,
    evidence: {
      all: [...games].reverse().map(gameEvidence),
      blunders: games.flatMap((g) => g.moves.filter((m) => m.classification === 'blunder').map((m) => moveEvidence(g, m))),
      errors: errorMoves,
    },
  }
}

const TIMECLASS_ORDER: readonly TimeClass[] = TIME_CLASSES

function openingStats(games: readonly StatsGame[], minGames: number): OpeningStats {
  const byFamily = new Map<string, StatsGame[]>()
  for (const g of games) {
    if (!g.family) continue
    byFamily.set(g.family, [...(byFamily.get(g.family) ?? []), g])
  }
  const rows: OpeningRow[] = [...byFamily].map(([family, list]) => {
    const r = emptyRecord()
    for (const g of list) r[g.outcome]++
    return {
      family,
      games: list.length,
      record: r,
      score: scoreOf(r),
      accuracy: mean(list.flatMap((g) => (g.accuracy == null ? [] : [g.accuracy]))),
      evidence: list.map(gameEvidence),
    }
  })
  rows.sort((a, b) => b.games - a.games || b.score - a.score || a.family.localeCompare(b.family))
  // Best / worst by score, then accuracy, among openings with enough games. The best must
  // score above the player's overall score with this colour and the worst below it, so a
  // 75% opening is never called the worst just because another did even better.
  const overall = emptyRecord()
  for (const g of games) overall[g.outcome]++
  const average = scoreOf(overall)
  const ranked = rows.filter((r) => r.games >= minGames).sort((a, b) => b.score - a.score || (b.accuracy ?? 0) - (a.accuracy ?? 0))
  const best = ranked.length >= 2 && ranked[0].score > average ? ranked[0].family : null
  const last = ranked[ranked.length - 1]
  const worst = ranked.length >= 2 && last.score < average ? last.family : null
  return { rows, best, worst }
}

function pressureStats(games: readonly StatsGame[]): PressureStats {
  const side = (low: boolean): PressureSide => {
    let moves = 0
    const accs: number[] = []
    const evidence: Evidence[] = []
    for (const g of games) {
      for (const m of g.moves) {
        if (m.isBook || m.lowTime !== low) continue
        moves++
        accs.push(m.accuracy)
        if (isError(m.classification)) evidence.push(moveEvidence(g, m))
      }
    }
    return { moves, errors: evidence.length, errorRate: moves ? (evidence.length / moves) * 100 : null, accuracy: mean(accs), evidence }
  }
  const low = side(true)
  const normal = side(false)
  return {
    games: games.filter((g) => g.moves.some((m) => m.lowTime != null)).length,
    low,
    normal,
    enough: low.moves >= MIN_PRESSURE_MOVES && normal.moves >= MIN_PRESSURE_MOVES,
  }
}
