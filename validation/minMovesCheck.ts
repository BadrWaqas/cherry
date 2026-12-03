/**
 * How many moves a player needs before the Chess.com-style estimate is
 * shown. Short games give a noisy average, so the estimate can miss badly.
 *
 *   npx tsx validation/minMovesCheck.ts
 *
 * Errors are all out-of-sample, for the shipped model and setting:
 *  - the 355-game rating-spread sample, leave-one-player-out (as in fitChessCom.ts);
 *  - the 90 fresh 1200–1500 games and the 25-game set, predicted by the
 *    shipped coefficients (neither was used for fitting).
 * Only players rated inside the shipped rating ranges count, as only they see
 * an estimate.
 *
 * Rule, fixed before the errors were looked at: players are split into move
 * bins 10–14, 15–19, 20–24 and 25–29, and compared with players who made 30+
 * moves. A bin is out of line if its mean absolute error is worse than the
 * 30+ group's beyond noise (bootstrap over sampled-player groups, 20,000
 * resamples, 95% interval of the difference wholly above zero). The minimum
 * is the lower edge of the lowest bin from which every bin upward is in line.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { ESTIMATE_MODELS } from '../src/core/accuracy/chessComEstimate'

const CONFIG = JSON.parse(readFileSync('src/config/chessComEstimate.json', 'utf8'))
const MAIN = 'validation/results/chesscom-sample-lite-d16-targeted.json'
const EXTRA = ['validation/results/experiments/speed/chesscom-sample-lite-d16-targeted-fresh1200.json', 'validation/results/chesscom-lite-d16-targeted.json']
const FIT_MIN_MOVES = 10 // the fit's own cut (unchanged)
const BINS: [number, number][] = [
  [10, 15],
  [15, 20],
  [20, 25],
  [25, 30],
]
const REF: [number, number] = [30, Infinity]
const ITER = 20000

type Side = 'w' | 'b'
interface Game {
  url: string
  group?: number
  ratings: Record<Side, number | null>
  plies: number
  chesscom: Record<Side, number>
  cherry: Record<Side, number | null>
  moveStats: Record<Side, { mean: number | null }>
}
interface Row {
  url: string
  side: Side
  group: string
  rating: number
  moves: number
  cc: number
  mean: number
}
const model = ESTIMATE_MODELS.find((m) => m.id === CONFIG.model)!
const feats = (r: Row) => model.features({ mean: r.mean, rating: r.rating })
const rowsOf = (file: string): Row[] =>
  (JSON.parse(readFileSync(file, 'utf8')).games as Game[]).flatMap((g, gi) =>
    (['w', 'b'] as Side[]).flatMap((s): Row[] => {
      const moves = s === 'w' ? Math.ceil(g.plies / 2) : Math.floor(g.plies / 2)
      const rating = g.ratings[s]
      const mean = g.moveStats?.[s]?.mean
      if (rating == null || mean == null || g.cherry[s] == null || moves < FIT_MIN_MOVES) return []
      return [{ url: g.url, side: s, group: `${file}#${g.group ?? `g${gi}`}`, rating, moves, cc: g.chesscom[s], mean }]
    }),
  )

function leastSquares(xs: number[][], ys: number[]): number[] {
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
const predict = (coef: number[], r: Row) => Math.max(0, Math.min(100, feats(r).reduce((t, v, j) => t + v * coef[j], 0)))
const shown = (r: Row) => (CONFIG.validRatingRanges as number[][]).some(([lo, hi]) => r.rating >= lo && r.rating < hi)

// Leave-one-player-out on the fitting sample, exactly as the fit is scored.
const main = rowsOf(MAIN)
const scored: (Row & { err: number; source: string })[] = []
for (const g of new Set(main.map((r) => r.group))) {
  const train = main.filter((r) => r.group !== g)
  const coef = leastSquares(train.map(feats), train.map((r) => r.cc))
  for (const r of main.filter((r) => r.group === g)) scored.push({ ...r, err: Math.abs(predict(coef, r) - r.cc), source: 'sample (leave-one-player-out)' })
}
// Held-out sets, predicted by the shipped coefficients.
const seen = new Set(main.map((r) => `${r.url}|${r.side}`))
for (const f of EXTRA)
  for (const r of rowsOf(f)) {
    if (seen.has(`${r.url}|${r.side}`)) continue
    seen.add(`${r.url}|${r.side}`)
    scored.push({ ...r, err: Math.abs(predict(CONFIG.coefficients, r) - r.cc), source: f.includes('fresh') ? 'fresh 1200–1500 games' : '25-game set' })
  }
const rows = scored.filter(shown)

const inBin = ([lo, hi]: [number, number]) => (r: Row) => r.moves >= lo && r.moves < hi
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * xs.length) - 1)]
const describe = (rs: typeof rows) => {
  const e = rs.map((r) => r.err)
  return { n: rs.length, mae: mean(e), p80: pct(e, 0.8), p90: pct(e, 0.9), max: Math.max(...e) }
}

const groups = [...new Set(rows.map((r) => r.group))]
const byGroup = new Map(groups.map((g) => [g, rows.filter((r) => r.group === g)]))
let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const ref = rows.filter(inBin(REF))
const bins = BINS.map((bin) => {
  const rs = rows.filter(inBin(bin))
  const diffs: number[] = []
  for (let i = 0; i < ITER; i++) {
    const sample = Array.from({ length: groups.length }, () => byGroup.get(groups[Math.floor(rand() * groups.length)])!).flat()
    const b = sample.filter(inBin(bin))
    const a = sample.filter(inBin(REF))
    if (b.length && a.length) diffs.push(mean(b.map((r) => r.err)) - mean(a.map((r) => r.err)))
  }
  diffs.sort((x, y) => x - y)
  const ci = [diffs[Math.floor(0.025 * diffs.length)], diffs[Math.ceil(0.975 * diffs.length) - 1]]
  const d = describe(rs)
  return { bin, ...d, diff: d.mae - describe(ref).mae, ci, outOfLine: ci[0] > 0 }
})
let minMoves = REF[0]
for (let i = bins.length - 1; i >= 0 && !bins[i].outOfLine; i--) minMoves = bins[i].bin[0]

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const result = {
  players: rows.length,
  sources: Object.fromEntries([...new Set(rows.map((r) => r.source))].map((s) => [s, rows.filter((r) => r.source === s).length])),
  reference: { moves: '30+', ...Object.fromEntries(Object.entries(describe(ref)).map(([k, v]) => [k, round(v)])) },
  bins: bins.map((b) => ({
    moves: `${b.bin[0]}–${b.bin[1] - 1}`,
    n: b.n,
    mae: round(b.mae),
    p80: round(b.p80, 1),
    p90: round(b.p90, 1),
    max: round(b.max, 1),
    diff: round(b.diff),
    ci: b.ci.map((x) => round(x)),
    outOfLine: b.outOfLine,
  })),
  minMoves,
  shownAtMin: Object.fromEntries(Object.entries(describe(rows.filter((r) => r.moves >= minMoves))).map(([k, v]) => [k, round(v)])),
  hiddenAtMin: rows.filter((r) => r.moves < minMoves).length,
  /** The held-out sets alone (never used for fitting), at the chosen minimum. */
  heldOutShownAtMin: Object.fromEntries(
    Object.entries(describe(rows.filter((r) => r.moves >= minMoves && !r.source.startsWith('sample')))).map(([k, v]) => [k, round(v)]),
  ),
}
writeFileSync('validation/results/min-moves.json', JSON.stringify(result, null, 1) + '\n')
console.log(JSON.stringify(result, null, 1))
