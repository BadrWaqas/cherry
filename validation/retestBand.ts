/**
 * Out-of-sample re-test of one rating band for the Chess.com-style estimate:
 * one line + targeted second-best (depth 16) against the current two lines
 * (depth 16), on players who were not in the original sample.
 *
 *   npx tsx validation/retestBand.ts [--dir validation/results/experiments/speed] [--fresh-tag fresh1200]
 *        [--band 1200-1500] [--candidate lite-d16-targeted]
 *
 * Rule, fixed before the fresh games were collected: the candidate ships if
 * its estimate error in the band on the fresh players is not worse than the
 * current setting's beyond noise; otherwise two lines at depth 16 stay.
 *
 * Method: each setting's estimate (the app's model) is fitted on that
 * setting's original 360-game sample, exactly as it would ship, then
 * predicts the fresh players. The fresh players were never used for fitting,
 * so no cross-validation is needed. Noise: paired bootstrap over sampled-
 * player groups (20,000 resamples): both settings are scored on the same
 * resample and the 95% interval of the difference (candidate − current) is
 * taken. "Worse beyond noise" means the whole interval is above zero. This is
 * a single pre-registered test, so no multiple-comparisons correction applies.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { ESTIMATE_MODELS } from '../src/core/accuracy/chessComEstimate'

const argv = process.argv.slice(2)
const arg = (n: string, d: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d)
const DIR = arg('dir', 'validation/results/experiments/speed')
const FRESH = arg('fresh-tag', 'fresh1200')
const [LO, HI] = arg('band', '1200-1500').split('-').map(Number)
const CURRENT = 'lite-d16'
const CANDIDATE = arg('candidate', 'lite-d16-targeted')
const ITER = 20000
const MIN_MOVES = 10

type Side = 'w' | 'b'
interface CcGame {
  url: string
  group?: number
  ratings: Record<Side, number | null>
  plies: number
  chesscom: Record<Side, number>
  cherry: Record<Side, number | null>
  moveStats: Record<Side, { mean: number | null }>
}
interface Row {
  key: string
  group: number
  rating: number
  cc: number
  mean: number
}
const load = (f: string) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')).games as CcGame[]
const rowsOf = (games: CcGame[]) =>
  games.flatMap((g, gi) =>
    (['w', 'b'] as Side[]).flatMap((s): Row[] => {
      const moves = s === 'w' ? Math.ceil(g.plies / 2) : Math.floor(g.plies / 2)
      const rating = g.ratings[s]
      const mean = g.moveStats[s].mean
      if (rating == null || mean == null || g.cherry[s] == null || moves < MIN_MOVES) return []
      return [{ key: `${g.url}|${s}`, group: g.group ?? 100000 + gi, rating, cc: g.chesscom[s], mean }]
    }),
  )

const model = ESTIMATE_MODELS.find((m) => m.id === JSON.parse(readFileSync('src/config/chessComEstimate.json', 'utf8')).model)!
const feats = (r: Row) => model.features({ mean: r.mean, rating: r.rating })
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

/** Per fresh player in the band: absolute error of the estimate fitted on the setting's original sample. */
function bandErrors(setting: string) {
  const train = rowsOf(load(`chesscom-sample-${setting}-large.json`))
  const coef = leastSquares(train.map(feats), train.map((r) => r.cc))
  const errs = new Map<string, { group: number; err: number }>()
  for (const r of rowsOf(load(`chesscom-sample-${setting}-${FRESH}.json`))) {
    if (r.rating < LO || r.rating >= HI) continue
    const p = Math.max(0, Math.min(100, feats(r).reduce((t, v, j) => t + v * coef[j], 0)))
    errs.set(r.key, { group: r.group, err: Math.abs(p - r.cc) })
  }
  return errs
}

const cur = bandErrors(CURRENT)
const cand = bandErrors(CANDIDATE)
const keys = [...cur.keys()].filter((k) => cand.has(k))
const groups = [...new Set(keys.map((k) => cur.get(k)!.group))]
const byGroup = new Map(groups.map((g) => [g, keys.filter((k) => cur.get(k)!.group === g)]))
const mae = (m: typeof cur, ks: string[]) => ks.reduce((t, k) => t + m.get(k)!.err, 0) / ks.length

let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const diffs = Array.from({ length: ITER }, () => {
  const ks = Array.from({ length: groups.length }, () => groups[Math.floor(rand() * groups.length)]).flatMap((g) => byGroup.get(g)!)
  return mae(cand, ks) - mae(cur, ks)
}).sort((a, b) => a - b)
const ci = [diffs[Math.floor(0.025 * ITER)], diffs[Math.ceil(0.975 * ITER) - 1]]
const result = {
  band: [LO, HI],
  players: keys.length,
  groups: groups.length,
  currentMae: mae(cur, keys),
  candidateMae: mae(cand, keys),
  diff: mae(cand, keys) - mae(cur, keys),
  ci,
  worseBeyondNoise: ci[0] > 0,
  decision: ci[0] > 0 ? `keep ${CURRENT}` : `ship ${CANDIDATE}`,
}
writeFileSync(`${DIR}/retest-${LO}-${HI}.json`, JSON.stringify(result, null, 1))
console.log(result)
