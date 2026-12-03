/**
 * Fits Cherry's "Chess.com-style estimate" from the rating-spread sample.
 *
 *   npx tsx validation/fitChessCom.ts
 *
 * Input:  validation/results/chesscom-sample-lite-d16-targeted.json (from
 *         `npm run validate -- --only chesscom --chesscom-sample`)
 * Output: validation/results/chesscom-fit.json  (model comparison, per-band errors)
 *         src/config/chessComEstimate.json      (the coefficients the app uses)
 *
 * Every candidate model is scored by leave-one-player-out cross-validation:
 * all games of one sampled player are predicted by a fit that never saw them
 * (leave-one-game-out is reported too).
 * The best model is kept, and the estimate is only enabled for rating bands
 * where its cross-validated error holds up.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { ESTIMATE_MODELS } from '../src/core/accuracy/chessComEstimate'

const argv = process.argv.slice(2)
const INPUT = argv.includes('--input') ? argv[argv.indexOf('--input') + 1] : 'validation/results/chesscom-sample-lite-d16-targeted.json'
/**
 * Games never used for fitting (fresh 1200–1500 players, the 25-game set).
 * Their errors are pooled with the leave-one-player-out errors for the error
 * range the app's tooltip quotes, so it is not tighter than held-out games show.
 */
const HELD_OUT = ['validation/results/experiments/speed/chesscom-sample-lite-d16-targeted-fresh1200.json', 'validation/results/chesscom-lite-d16-targeted.json']
/** --dry-run prints the comparison without writing the config or results. */
const DRY_RUN = argv.includes('--dry-run')
const BANDS: [number, number][] = [
  [600, 900],
  [900, 1200],
  [1200, 1500],
  [1500, 1800],
  [1800, 2100],
  [2100, 2500],
]
/** A band is enabled only if its cross-validated error is this low... */
const MAX_BAND_MAE = 5
/** ...and it has at least this many player results. */
const MIN_BAND_N = 30
/** Players with at least this many moves are used for fitting. */
const FIT_MIN_MOVES = 10
/**
 * Players with fewer moves than this get no estimate in the app: below 20 the
 * error was worse than for longer games beyond noise (validation/minMovesCheck.ts,
 * validation/results/min-moves.json). The error figures and band checks below
 * describe only the players who are shown an estimate; the fit itself still
 * uses everyone from FIT_MIN_MOVES up.
 */
const MIN_MOVES = 20

type Side = 'w' | 'b'
interface SampleGame {
  url: string
  group?: number
  ratings: Record<Side, number | null>
  plies: number
  chesscom: Record<Side, number>
  cherry: Record<Side, number | null>
  moveStats: Record<Side, { mean: number | null; harmonic: number | null }>
}
interface Row {
  game: number
  /** Anonymous sampled-player group (falls back to the game). */
  group: number
  rating: number
  moves: number
  cc: number
  mean: number
  lichess: number
}

// ---------- data ----------
const run = JSON.parse(readFileSync(INPUT, 'utf8')) as { meta: Record<string, unknown>; games: SampleGame[] }
const rows: Row[] = []
run.games.forEach((g, gi) => {
  for (const s of ['w', 'b'] as Side[]) {
    const moves = s === 'w' ? Math.ceil(g.plies / 2) : Math.floor(g.plies / 2)
    const rating = g.ratings[s]
    const mean = g.moveStats[s].mean
    if (rating == null || mean == null || g.cherry[s] == null || moves < FIT_MIN_MOVES) continue
    rows.push({ game: gi, group: g.group ?? 100000 + gi, rating, moves, cc: g.chesscom[s], mean, lichess: g.cherry[s]! })
  }
})

// ---------- models ----------
// The candidate models come from the app's own code, so features can never drift apart.
interface Model {
  id: string
  description: string
  features: (r: Row) => number[]
}
const MODELS: Model[] = ESTIMATE_MODELS.map((m) => ({
  id: m.id,
  description: m.description,
  features: (r: Row) => m.features({ mean: r.mean, rating: r.rating }),
}))

/** Ordinary least squares via the normal equations (tiny systems, small ridge for stability). */
function fit(xs: number[][], ys: number[]): number[] {
  const k = xs[0].length
  const A = Array.from({ length: k }, () => new Array(k + 1).fill(0))
  xs.forEach((x, n) => {
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j]
      A[i][k] += x[i] * ys[n]
    }
  })
  for (let i = 1; i < k; i++) A[i][i] += 1e-6
  for (let c = 0; c < k; c++) {
    let p = c
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let r = 0; r < k; r++) {
      if (r === c) continue
      const f = A[r][c] / A[c][c]
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j]
    }
  }
  return A.map((row, i) => row[k] / row[i])
}
const predict = (coef: number[], x: number[]) => Math.max(0, Math.min(100, x.reduce((t, v, i) => t + v * coef[i], 0)))

/**
 * Cross-validated predictions for every row. `by: 'game'` leaves one game out
 * at a time; `by: 'group'` leaves out every game of one sampled player, which
 * is stricter (a player's games resemble each other).
 */
function crossValidate(model: Model, by: 'game' | 'group'): number[] {
  const preds = new Array(rows.length).fill(0)
  const keys = [...new Set(rows.map((r) => r[by]))]
  for (const k of keys) {
    const train = rows.filter((r) => r[by] !== k)
    const coef = fit(train.map(model.features), train.map((r) => r.cc))
    rows.forEach((r, i) => {
      if (r[by] === k) preds[i] = predict(coef, model.features(r))
    })
  }
  return preds
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
/** Nearest-rank percentile: the smallest value that at least `p` of the values are at or below. */
const percentile = (xs: number[], p: number) => {
  if (!xs.length) return NaN
  const sorted = [...xs].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]
}
const stats = (pred: number[], idx: number[]) => {
  const err = idx.map((i) => pred[i] - rows[i].cc)
  const abs = err.map(Math.abs)
  return {
    n: idx.length,
    mae: idx.length ? mean(abs) : NaN,
    bias: idx.length ? mean(err) : NaN,
    within5: idx.length ? err.filter((e) => Math.abs(e) <= 5).length / idx.length : NaN,
    /** 80% / 90% of player results are within this many points of Chess.com. */
    p80: percentile(abs, 0.8),
    p90: percentile(abs, 0.9),
    max: idx.length ? Math.max(...abs) : NaN,
  }
}
const all = rows.map((_, i) => i)
/** Player results the app would show an estimate for. */
const shown = all.filter((i) => rows[i].moves >= MIN_MOVES)
const inBand = ([lo, hi]: [number, number]) => shown.filter((i) => rows[i].rating >= lo && rows[i].rating < hi)

const comparison = MODELS.map((m) => {
  const preds = crossValidate(m, 'group') // stricter test decides
  const byGame = crossValidate(m, 'game')
  return { model: m, preds, byGame, overall: stats(preds, all), overallByGame: stats(byGame, all), shown: stats(preds, shown) }
})
comparison.sort((a, b) => a.overall.mae - b.overall.mae)
// Prefer the simplest model unless a more complex one is clearly better.
const TIE_MARGIN = 0.05
const simplest = (m: Model) => MODELS.indexOf(m) // MODELS are listed from simplest to most complex
const best = comparison
  .filter((c) => c.overall.mae <= comparison[0].overall.mae + TIE_MARGIN)
  .sort((a, b) => complexity(a.model) - complexity(b.model) || simplest(a.model) - simplest(b.model))[0]
function complexity(m: Model) {
  return m.features({ game: 0, group: 0, rating: 1500, moves: 0, cc: 0, mean: 80, lichess: 0 }).length
}
const lichessPreds = rows.map((r) => r.lichess)

const bands = BANDS.map((band) => {
  const idx = inBand(band)
  const est = stats(best.preds, idx)
  const lichess = stats(lichessPreds, idx)
  return {
    band,
    estimate: est,
    estimateLeaveOneGameOut: stats(best.byGame, idx),
    lichessMethod: lichess,
    enabled: est.n >= MIN_BAND_N && est.mae <= MAX_BAND_MAE,
  }
})

// Final coefficients: fit the chosen model on everything.
const coef = fit(rows.map(best.model.features), rows.map((r) => r.cc))
const enabledRanges = bands.filter((b) => b.enabled).map((b) => b.band)

// Error range the app quotes: every out-of-sample error for a player who is
// shown an estimate (leave-one-player-out here, plus the held-out games).
const sampleUrls = new Set(run.games.map((g) => g.url))
const heldOutErrors = HELD_OUT.flatMap((file) =>
  (JSON.parse(readFileSync(file, 'utf8')).games as SampleGame[]).flatMap((g) =>
    sampleUrls.has(g.url)
      ? []
      : (['w', 'b'] as Side[]).flatMap((s) => {
          const moves = s === 'w' ? Math.ceil(g.plies / 2) : Math.floor(g.plies / 2)
          const rating = g.ratings[s]
          const mean = g.moveStats?.[s]?.mean
          if (rating == null || mean == null || g.cherry[s] == null || moves < MIN_MOVES) return []
          if (!enabledRanges.some(([lo, hi]) => rating >= lo && rating < hi)) return []
          const row: Row = { game: -1, group: -1, rating, moves, cc: g.chesscom[s], mean, lichess: g.cherry[s]! }
          return [Math.abs(predict(coef, best.model.features(row)) - row.cc)]
        }),
  ),
)
const shownInRange = shown.filter((i) => enabledRanges.some(([lo, hi]) => rows[i].rating >= lo && rows[i].rating < hi))
const pooledErrors = [...shownInRange.map((i) => Math.abs(best.preds[i] - rows[i].cc)), ...heldOutErrors]

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d
const config = {
  $comment:
    'Generated by validation/fitChessCom.ts — re-run it to update. Estimates Chess.com accuracy from the plain average of Cherry’s per-move accuracies (some candidate models also use the Chess.com rating). The estimate is only shown for the engine settings and Chess.com rating ranges listed here; see validation/REPORT.md.',
  model: best.model.id,
  formula: best.model.description,
  featureScaling: 'mean = (average move accuracy − 80) / 10; rating = (Chess.com rating − 1500) / 1000',
  coefficients: coef.map((c) => round(c, 5)),
  minMoves: MIN_MOVES,
  ratingScale: 'chess.com',
  validRatingRanges: enabledRanges,
  calibratedWith: { engine: (run.meta.engine as string) ?? 'lite', depth: (run.meta.depth as number) ?? 16, multiPv: (run.meta.multiPv as number) ?? 2, secondLine: (run.meta.secondLine as string) ?? 'multipv' },
  /** Leave-one-player-out errors over the players who are shown an estimate (minMoves and up). */
  crossValidatedMae: round(best.shown.mae, 2),
  /** Leave-one-player-out absolute error that 80% / 90% of those player results fall within. */
  crossValidatedErrorRange: { p80: round(best.shown.p80, 2), p90: round(best.shown.p90, 2) },
  /** What the app quotes: 80% / 90% of all out-of-sample errors (leave-one-player-out plus held-out games) for players shown an estimate. */
  errorRange: { p80: round(percentile(pooledErrors, 0.8), 2), p90: round(percentile(pooledErrors, 0.9), 2), players: pooledErrors.length, heldOutPlayers: heldOutErrors.length },
  fittedOn: { games: new Set(rows.map((r) => r.game)).size, players: rows.length, date: new Date().toISOString().slice(0, 10) },
}
mkdirSync('src/config', { recursive: true })
if (!DRY_RUN) writeFileSync('src/config/chessComEstimate.json', JSON.stringify(config, null, 2) + '\n')

if (!DRY_RUN) writeFileSync(
  'validation/results/chesscom-fit.json',
  JSON.stringify(
    {
      input: INPUT,
      rows: rows.length,
      games: config.fittedOn.games,
      rules: { fitMinMoves: FIT_MIN_MOVES, minMoves: MIN_MOVES, maxBandMae: MAX_BAND_MAE, minBandN: MIN_BAND_N, tieMargin: TIE_MARGIN },
      groups: new Set(rows.map((r) => r.group)).size,
      validation: 'leave-one-player-out (all games of a sampled player held out together); leave-one-game-out shown for comparison',
      models: comparison.map((c) => ({
        id: c.model.id,
        formula: c.model.description,
        ...roundStats(c.overall),
        leaveOneGameOutMae: Math.round(c.overallByGame.mae * 100) / 100,
      })),
      chosen: best.model.id,
      shown: { ...roundStats(best.shown), note: `players with ${MIN_MOVES}+ moves, who are shown an estimate` },
      hiddenTooShort: roundStats(stats(best.preds, all.filter((i) => rows[i].moves < MIN_MOVES))),
      bands: bands.map((b) => ({
        band: b.band,
        enabled: b.enabled,
        estimate: roundStats(b.estimate),
        estimateLeaveOneGameOut: roundStats(b.estimateLeaveOneGameOut),
        lichessMethod: roundStats(b.lichessMethod),
      })),
      outsideBands: roundStats(stats(best.preds, shown.filter((i) => rows[i].rating < 600 || rows[i].rating >= 2500))),
      coefficients: config.coefficients,
    },
    null,
    1,
  ),
)

function roundStats(s: ReturnType<typeof stats>) {
  return { n: s.n, mae: round(s.mae, 2), bias: round(s.bias, 2), within5: round(s.within5, 3), p80: round(s.p80, 1), p90: round(s.p90, 1), max: round(s.max, 1) }
}

console.log(`${rows.length} player results from ${config.fittedOn.games} games`)
for (const c of comparison)
  console.log(
    `  ${c.model.id.padEnd(32)} leave-player-out MAE ${c.overall.mae.toFixed(2)} (leave-game-out ${c.overallByGame.mae.toFixed(2)})  within 5: ${(c.overall.within5 * 100).toFixed(0)}%`,
  )
console.log(`chosen: ${best.model.id}  (all ${FIT_MIN_MOVES}+ moves: 80% within ${best.overall.p80.toFixed(1)}, 90% within ${best.overall.p90.toFixed(1)}, worst ${best.overall.max.toFixed(1)})`)
console.log(`quoted error range (${pooledErrors.length} out-of-sample players, ${heldOutErrors.length} held out): 80% within ${percentile(pooledErrors, 0.8).toFixed(2)}, 90% within ${percentile(pooledErrors, 0.9).toFixed(2)}`)
console.log(`shown (${MIN_MOVES}+ moves, n=${best.shown.n}): MAE ${best.shown.mae.toFixed(2)}, 80% within ${best.shown.p80.toFixed(1)}, 90% within ${best.shown.p90.toFixed(1)}, worst ${best.shown.max.toFixed(1)}`)
for (const b of bands)
  console.log(
    `  ${b.band.join('-').padEnd(10)} n=${String(b.estimate.n).padStart(3)}  estimate MAE ${b.estimate.mae.toFixed(2)} (bias ${b.estimate.bias.toFixed(1)})  80%/90% within ${b.estimate.p80.toFixed(1)}/${b.estimate.p90.toFixed(1)}  lichess-method MAE ${b.lichessMethod.mae.toFixed(2)}  ${b.enabled ? 'ENABLED' : 'off'}`,
  )
