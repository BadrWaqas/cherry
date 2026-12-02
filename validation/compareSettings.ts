/**
 * Compares engine settings for the final pass against Cherry's current one,
 * with a paired bootstrap to tell real differences from sampling noise.
 *
 *   npx tsx validation/compareSettings.ts [--dir validation/results/experiments/speed] [--tag large]
 *        [--timings validation/results/experiments/speed/timings.json]
 *
 * Each setting needs three result files from validation/run.ts (same --tag
 * and --out-dir): lichess-<setting>-<tag>.json (Lichess-analysed games),
 * chesscom-<setting>-<tag>.json (Chess.com games) and
 * chesscom-sample-<setting>-<tag>.json (the rating-spread sample).
 *
 * Noise margin: the engine is deterministic, so re-running a setting gives
 * identical numbers. The uncertainty is in which games happen to be in the
 * sample. Each difference (candidate − current) is therefore bootstrapped:
 * games (or, for the estimate, sampled players) are resampled with
 * replacement, both settings are measured on the same resample, and the 95%
 * interval of the difference is reported. A candidate fails a measure only
 * when that whole interval is on the worse side.
 *
 * Multiple comparisons: each candidate is tested on 10 measures, so a few
 * "worse" verdicts can appear by chance. Every measure also gets a one-sided
 * bootstrap p-value (the share of resamples where the candidate is not worse),
 * and Holm's step-down correction is applied across the 10 at the same
 * one-sided 2.5% level. A fail that survives Holm is very unlikely to be a
 * false alarm. --seed and --iter change the bootstrap's random stream and size.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { ESTIMATE_MODELS } from '../src/core/accuracy/chessComEstimate'

const argv = process.argv.slice(2)
const arg = (n: string, d: string) => (argv.includes(`--${n}`) ? argv[argv.indexOf(`--${n}`) + 1] : d)
const DIR = arg('dir', 'validation/results/experiments/speed')
const TAG = arg('tag', 'large')
const TIMINGS = arg('timings', `${DIR}/timings.json`)
const CURRENT = 'lite-d16'
const ITER = Number(arg('iter', '20000'))
const BANDS: [number, number][] = [[600, 900], [900, 1200], [1200, 1500], [1500, 1800], [1800, 2100], [2100, 2500]]
const MIN_MOVES = 10

type Side = 'w' | 'b'
const SIDES: Side[] = ['w', 'b']
interface LichessGame {
  id: string
  lichess: { accuracy: Record<Side, number | null> }
  cherry: { accuracy: Record<Side, number | null> }
  bestMoveAgreementOnJudgedMoves: number | null
  perMove: { lichessJudgment: string | null; cherryJudgment: string | null; cherryClass: string }[]
}
interface CcGame {
  url: string
  group?: number
  ratings: Record<Side, number | null>
  plies: number
  chesscom: Record<Side, number>
  cherry: Record<Side, number | null>
  moveStats: Record<Side, { mean: number | null }>
  perMove?: string[]
}
const load = <T>(f: string): T[] | null => (existsSync(`${DIR}/${f}`) ? (JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')).games as T[]) : null)

// ---------- settings present ----------
const settings = readdirSync(DIR)
  .map((f) => new RegExp(`^lichess-(.+)-${TAG}\\.json$`).exec(f)?.[1])
  .filter((s): s is string => !!s)
  .filter((s) => load(`chesscom-${s}-${TAG}.json`) && load(`chesscom-sample-${s}-${TAG}.json`))
if (!settings.includes(CURRENT)) throw new Error(`No complete results for the current setting (${CURRENT}) in ${DIR}`)
const describe = (s: string) => {
  const d = /d(\d+)/.exec(s)?.[1]
  return s.includes('targeted') ? `one line + targeted, depth ${d}` : s.includes('mpv1') ? `one line only, depth ${d}` : `two lines, depth ${d}`
}

// ---------- per-unit measures ----------
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
/** Per Lichess game: [sum |acc error|, players, judgment agreements, judged moves (all), best-move agreements, Lichess-judged moves]. */
function lichessUnits(games: LichessGame[]) {
  return games.map((g) => {
    let err = 0
    let players = 0
    for (const s of SIDES) {
      const l = g.lichess.accuracy[s]
      const c = g.cherry.accuracy[s]
      if (l != null && c != null) {
        err += Math.abs(c - l)
        players++
      }
    }
    const agreeJ = g.perMove.filter((m) => (m.lichessJudgment?.toLowerCase() ?? null) === (m.cherryJudgment ?? null)).length
    const flagged = g.perMove.filter((m) => m.lichessJudgment).length
    const agreeBest = ((g.bestMoveAgreementOnJudgedMoves ?? 0) * flagged) / 100
    return [err, players, agreeJ, g.perMove.length, agreeBest, flagged]
  })
}
const ratio = (units: number[][], idx: number[], a: number, b: number) => {
  let x = 0
  let y = 0
  for (const i of idx) {
    x += units[i][a]
    y += units[i][b]
  }
  return x / y
}

/** Leave-one-player-out errors of the refitted estimate (the model the app uses), one row per player result. */
function estimateRows(games: CcGame[]) {
  const model = ESTIMATE_MODELS.find((m) => m.id === JSON.parse(readFileSync('src/config/chessComEstimate.json', 'utf8')).model)!
  const rows: { group: number; rating: number; cc: number; mean: number }[] = []
  games.forEach((g, gi) => {
    for (const s of SIDES) {
      const moves = s === 'w' ? Math.ceil(g.plies / 2) : Math.floor(g.plies / 2)
      const rating = g.ratings[s]
      const m = g.moveStats[s].mean
      if (rating == null || m == null || g.cherry[s] == null || moves < MIN_MOVES) continue
      rows.push({ group: g.group ?? 100000 + gi, rating, cc: g.chesscom[s], mean: m })
    }
  })
  const feats = (r: (typeof rows)[number]) => model.features({ mean: r.mean, rating: r.rating })
  const errs = rows.map(() => 0)
  for (const k of new Set(rows.map((r) => r.group))) {
    const train = rows.filter((r) => r.group !== k)
    const coef = leastSquares(train.map(feats), train.map((r) => r.cc))
    rows.forEach((r, i) => {
      if (r.group !== k) return
      const p = Math.max(0, Math.min(100, feats(r).reduce((t, v, j) => t + v * coef[j], 0)))
      errs[i] = Math.abs(p - r.cc)
    })
  }
  return rows.map((r, i) => ({ ...r, err: errs[i] }))
}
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

// ---------- bootstrap ----------
let seed = Number(arg('seed', '12345'))
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const resample = (n: number) => Array.from({ length: n }, () => Math.floor(rand() * n))
const ci = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return [s[Math.floor(0.025 * s.length)], s[Math.ceil(0.975 * s.length) - 1]]
}

// ---------- compare ----------
const cur = {
  li: lichessUnits(load<LichessGame>(`lichess-${CURRENT}-${TAG}.json`)!),
  liGames: load<LichessGame>(`lichess-${CURRENT}-${TAG}.json`)!,
  cc: load<CcGame>(`chesscom-${CURRENT}-${TAG}.json`)!,
  est: estimateRows(load<CcGame>(`chesscom-sample-${CURRENT}-${TAG}.json`)!),
  sample: load<CcGame>(`chesscom-sample-${CURRENT}-${TAG}.json`)!,
}
const timings = existsSync(TIMINGS) ? (JSON.parse(readFileSync(TIMINGS, 'utf8')) as Record<string, { a54Seconds: number[] }>) : {}

interface Measure {
  name: string
  /** +1: higher is better; −1: lower is better. */
  better: 1 | -1
  value: number
  diff: number | null
  ci: number[] | null
  verdict: 'better' | 'worse' | 'within noise' | ''
  /** One-sided bootstrap p-value for "the candidate is worse". */
  p: number | null
  /** Whether "worse" survives Holm's correction over all measures. */
  holmWorse?: boolean
}
const ALPHA = 0.025
/** Share of resampled differences on the not-worse side, i.e. how often the data are compatible with "no worse". */
const pWorse = (diffs: number[], better: 1 | -1) => (diffs.filter((d) => (better === 1 ? d >= 0 : d <= 0)).length + 1) / (diffs.length + 1)
function holm(results: Measure[]) {
  const tested = results.filter((r) => r.p != null).sort((a, b) => a.p! - b.p!)
  let stop = false
  tested.forEach((r, k) => {
    if (!stop && r.p! <= ALPHA / (tested.length - k)) r.holmWorse = true
    else {
      stop = true
      r.holmWorse = false
    }
  })
}

/** Great/Brilliant labels that differ from the current setting, move by move, over every game. */
function labelChanges(s: string) {
  const pairs: [string, string][] = []
  const liS = load<LichessGame>(`lichess-${s}-${TAG}.json`)!
  liS.forEach((g, i) => g.perMove.forEach((m, j) => pairs.push([cur.liGames[i].perMove[j].cherryClass, m.cherryClass])))
  for (const [a, b] of [
    [cur.cc, load<CcGame>(`chesscom-${s}-${TAG}.json`)!],
    [cur.sample, load<CcGame>(`chesscom-sample-${s}-${TAG}.json`)!],
  ] as const) {
    a.forEach((g, i) => g.perMove?.forEach((c, j) => pairs.push([c, b[i].perMove?.[j] ?? c])))
  }
  const count = (lab: string) => {
    const before = pairs.filter(([x]) => x === lab).length
    const gained = pairs.filter(([x, y]) => x !== lab && y === lab).length
    const lost = pairs.filter(([x, y]) => x === lab && y !== lab).length
    return { before, gained, lost }
  }
  return { great: count('great'), brilliant: count('brilliant'), moves: pairs.length }
}

const out: Record<string, unknown> = {}
const md: string[] = []
for (const s of settings) {
  const li = lichessUnits(load<LichessGame>(`lichess-${s}-${TAG}.json`)!)
  const est = estimateRows(load<CcGame>(`chesscom-sample-${s}-${TAG}.json`)!)
  if (est.length !== cur.est.length) throw new Error(`${s}: sample rows differ from the current setting`)
  const nLi = li.length
  const liIdx = li.map((_, i) => i)
  const groups = [...new Set(cur.est.map((r) => r.group))]
  const rowsOf = new Map(groups.map((g) => [g, cur.est.flatMap((r, i) => (r.group === g ? [i] : []))]))

  const measures: { name: string; better: 1 | -1; f: (u: number[][], idx: number[]) => number; on: 'li' }[] = [
    { name: 'Mean accuracy error vs Lichess', better: -1, f: (u, idx) => ratio(u, idx, 0, 1), on: 'li' },
    { name: 'Judgment agreement with Lichess (per move)', better: 1, f: (u, idx) => ratio(u, idx, 2, 3), on: 'li' },
    { name: 'Same best move as Lichess (moves Lichess judged)', better: 1, f: (u, idx) => ratio(u, idx, 4, 5), on: 'li' },
  ]
  const results: Measure[] = []
  for (const m of measures) {
    const value = m.f(li, liIdx)
    const base = m.f(cur.li, liIdx)
    let r: Measure = { name: m.name, better: m.better, value, diff: null, ci: null, verdict: '', p: null }
    if (s !== CURRENT) {
      const diffs = Array.from({ length: ITER }, () => {
        const idx = resample(nLi)
        return m.f(li, idx) - m.f(cur.li, idx)
      })
      const c = ci(diffs)
      const worse = m.better === 1 ? c[1] < 0 : c[0] > 0
      const better = m.better === 1 ? c[0] > 0 : c[1] < 0
      r = { ...r, diff: value - base, ci: c, verdict: worse ? 'worse' : better ? 'better' : 'within noise', p: pWorse(diffs, m.better) }
    }
    results.push(r)
  }
  // Estimate error overall and per band (players resampled by sampled-player group).
  const estMeasure = (name: string, idxFilter: (i: number) => boolean) => {
    const rowsIn = (idx: number[]) => idx.filter(idxFilter)
    const mae = (rows: { err: number }[], idx: number[]) => mean(rowsIn(idx).map((i) => rows[i].err))
    const all = cur.est.map((_, i) => i)
    const value = mae(est, all)
    let r: Measure = { name, better: -1, value, diff: null, ci: null, verdict: '', p: null }
    if (s !== CURRENT) {
      const diffs = Array.from({ length: ITER }, () => {
        const idx = resample(groups.length).flatMap((k) => rowsOf.get(groups[k])!)
        return mae(est, idx) - mae(cur.est, idx)
      })
      const c = ci(diffs)
      r = { ...r, diff: value - mae(cur.est, all), ci: c, verdict: c[0] > 0 ? 'worse' : c[1] < 0 ? 'better' : 'within noise', p: pWorse(diffs, -1) }
    }
    return r
  }
  results.push(estMeasure('Chess.com-style estimate error, all players (refitted, leave-one-player-out)', () => true))
  for (const [lo, hi] of BANDS) {
    results.push(estMeasure(`  ${lo}–${hi}`, (i) => cur.est[i].rating >= lo && cur.est[i].rating < hi))
  }
  const labels = s === CURRENT ? null : labelChanges(s)
  if (s !== CURRENT) holm(results)
  const fails = results.filter((r) => r.verdict === 'worse').map((r) => r.name.trim())
  const holmFails = results.filter((r) => r.holmWorse).map((r) => r.name.trim())
  out[s] = { description: describe(s), measures: results, labels, fails, holmFails, a54Seconds: timings[s]?.a54Seconds ?? null }

  md.push(`### ${describe(s)}${s === CURRENT ? ' (current)' : ''}`, '')
  const t = timings[s]?.a54Seconds
  if (t) md.push(`A54-estimated final numbers: ${t.map((x) => `${Math.round(x)} s`).join(' / ')} for the three bench games (${Math.round(t.reduce((a, b) => a + b, 0))} s in all)`, '')
  md.push('| Measure | Value | Change vs current (95% interval) | Verdict | p (worse) | Worse after Holm |', '|---|---|---|---|---|---|')
  for (const r of results) {
    const pct = r.name.includes('agreement') || r.name.includes('Same best')
    const fmt = (x: number) => (pct ? `${(x * 100).toFixed(1)}%` : x.toFixed(2))
    const fd = (x: number) => (pct ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}` : `${x >= 0 ? '+' : ''}${x.toFixed(2)}`)
    md.push(`| ${r.name} | ${fmt(r.value)} | ${r.diff == null ? '–' : `${fd(r.diff)} (${fd(r.ci![0])} to ${fd(r.ci![1])})`} | ${r.verdict || '–'} | ${r.p == null ? '–' : r.p.toFixed(4)} | ${r.holmWorse == null ? '–' : r.holmWorse ? 'yes' : 'no'} |`)
  }
  if (labels) {
    md.push(
      '',
      `Great: ${labels.great.before} under the current setting, ${labels.great.gained} gained and ${labels.great.lost} lost. ` +
        `Brilliant: ${labels.brilliant.before}, ${labels.brilliant.gained} gained and ${labels.brilliant.lost} lost (over ${labels.moves} moves).`,
    )
    md.push('', fails.length ? `**Fails:** ${fails.join('; ')}` : '**Passes:** nothing is worse beyond the noise margin.')
    md.push('', holmFails.length ? `**Still worse after Holm's correction (10 measures):** ${holmFails.join('; ')}` : "**After Holm's correction (10 measures):** nothing is worse.")
  }
  md.push('')
}
writeFileSync(`${DIR}/comparison.json`, JSON.stringify(out, null, 1))
writeFileSync(`${DIR}/comparison.md`, md.join('\n'))
console.log(md.join('\n'))
