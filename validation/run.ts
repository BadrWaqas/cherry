/**
 * Validates Cherry against Lichess's own analysis and Chess.com's accuracy.
 *
 *   npm run validate -- [--engine lite|full] [--depth 16] [--second-line targeted|multipv|none]
 *                       [--pool 6] [--only lichess|chesscom] [--chesscom-sample] [--chesscom-sample-file f]
 *                       [--lichess-file validation/cache/lichess-games.json] [--tag name] [--out-dir validation/results]
 *                       [--chesscom-user name] [--chesscom-games 25] [--lichess-games 18]
 *
 * Layer 1 (formula check): Lichess's own per-move evals → Cherry's win%,
 *   accuracy and judgment code → compared with what Lichess reports. This
 *   isolates the maths from any engine differences.
 * Layer 2 (end to end): Cherry's engine analyses the same games; evals,
 *   accuracy and inaccuracy/mistake/blunder counts are compared with Lichess.
 * Layer 3 (Chess.com): Cherry's accuracy vs Chess.com's for reviewed games.
 *
 * Inputs are cached in validation/cache (run validation/discoverLichess.ts
 * first). Results go to validation/results/*.json; `npx tsx validation/report.ts`
 * turns them into validation/REPORT.md.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { parseGame } from '../src/core/chess/pgn'
import { gameAccuracy, harmonicMean } from '../src/core/accuracy/accuracy'
import { lichessJudgment } from '../src/core/classify/judgment'
import type { Judgment } from '../src/core/classify/types'
import { cappedCp, cp, type Score } from '../src/core/eval/score'
import { winPercent } from '../src/core/eval/winPercent'
import { loadOpeningBook } from '../src/core/openings/book'
import { buildReview, type GameReview } from '../src/core/review/buildReview'
import type { Color } from '../src/core/types'
import { analyzeGame, type SecondLine } from '../src/engine/analyzeGame'
import type { LichessGame } from '../src/sources/lichess'
import { lichessScores, lichessScoresOrNull } from './lichessData'
import type { ChessComGame } from '../src/sources/chesscom'
import { createNodeEnginePool } from './nodeEngine'

const args = new Map<string, string>()
process.argv.slice(2).forEach((a, i, all) => {
  if (a.startsWith('--')) args.set(a.slice(2), all[i + 1]?.startsWith('--') ? 'true' : (all[i + 1] ?? 'true'))
})
const ENGINE = (args.get('engine') ?? 'lite') as 'lite' | 'full'
const DEPTH = Number(args.get('depth') ?? 16)
const POOL = Number(args.get('pool') ?? Math.max(1, Math.min(cpus().length - 1, ENGINE === 'full' ? 3 : 6)))
const ONLY = args.get('only')
const CC_USER = args.get('chesscom-user')?.toLowerCase() ?? null
const CC_GAMES = Number(args.get('chesscom-games') ?? 25)
/** Analyse the rating-spread sample from sampleChessCom.ts instead of one player's archives. */
const CC_SAMPLE = args.has('chesscom-sample')
const CC_SAMPLE_FILE = args.get('chesscom-sample-file') ?? 'validation/cache/cc-sample.json'
const LI_GAMES = Number(args.get('lichess-games') ?? 18)
const NODES = args.has('nodes') ? Number(args.get('nodes')) : undefined
/** How the second-best move is found: targeted (Cherry's default), multipv (two lines everywhere, the previous default) or none. */
const SECOND_LINE = (args.get('second-line') ?? (args.get('multipv') === '1' ? 'none' : args.get('multipv') === '2' ? 'multipv' : 'targeted')) as SecondLine
const MULTIPV = SECOND_LINE === 'multipv' ? 2 : 1
const LICHESS_FILE = args.get('lichess-file') ?? 'validation/cache/lichess-games.json'
/** Extra name for the result files (e.g. "large" for the larger Lichess set). */
const EXTRA_TAG = args.get('tag')
const OUT_DIR = args.get('out-dir') ?? 'validation/results'
const TAG = `${ENGINE}-${NODES ? `n${NODES}` : `d${DEPTH}`}${{ multipv: '', targeted: '-targeted', none: '-mpv1' }[SECOND_LINE]}${EXTRA_TAG ? `-${EXTRA_TAG}` : ''}`

type JudgmentCounts = Record<Judgment, number>
const zero = (): JudgmentCounts => ({ inaccuracy: 0, mistake: 0, blunder: 0 })
const round1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10)

function countJudgments(list: { color: Color; judgment: Judgment | null }[]): Record<Color, JudgmentCounts> {
  const out = { w: zero(), b: zero() }
  for (const x of list) if (x.judgment) out[x.color][x.judgment]++
  return out
}

function lichessReportedCounts(g: LichessGame): Record<Color, JudgmentCounts> {
  const pick = (p: LichessGame['players']['white']) => ({
    inaccuracy: p.analysis?.inaccuracy ?? 0,
    mistake: p.analysis?.mistake ?? 0,
    blunder: p.analysis?.blunder ?? 0,
  })
  return { w: pick(g.players.white), b: pick(g.players.black) }
}

function evalDiffs(ours: Score[], theirs: Score[]) {
  let winSum = 0
  let cpSum = 0
  let maxWin = 0
  let maxAt = -1
  ours.forEach((s, i) => {
    const dw = Math.abs(winPercent(s) - winPercent(theirs[i]))
    const dc = Math.abs(cappedCp(s) - cappedCp(theirs[i]))
    winSum += dw
    cpSum += dc
    if (dw > maxWin) {
      maxWin = dw
      maxAt = i + 1
    }
  })
  return { meanWin: winSum / ours.length, meanCp: cpSum / ours.length, maxWin, maxAtPly: maxAt }
}

async function validateLichess(book: Awaited<ReturnType<typeof loadOpeningBook>>) {
  const file = LICHESS_FILE
  if (!existsSync(file)) throw new Error('Run `npx tsx validation/discoverLichess.ts` first.')
  const games = (JSON.parse(readFileSync(file, 'utf8')) as LichessGame[]).slice(0, LI_GAMES)
  const engines = createNodeEnginePool(POOL, ENGINE === 'full' ? 'single' : 'lite-single')
  const results = []
  try {
    for (const [n, g] of games.entries()) {
      const game = parseGame(g.pgn!)
      const theirs = lichessScores(g, game)
      const startColor = game.positions[0].sideToMove

      // Layer 1: Lichess's evals through Cherry's maths (initial eval = Lichess's legacy +15cp).
      const formulaAcc = gameAccuracy(
        [15, ...lichessScoresOrNull(g, game).map((s) => (s ? cappedCp(s) : null))],
        startColor,
      )
      const formulaJudg = countJudgments(
        game.moves.map((m, i) => ({
          color: m.color,
          judgment: lichessJudgment(i === 0 ? cp(15) : theirs[i - 1], theirs[i], m.color, false),
        })),
      )
      const lichessMarked = countJudgments(
        game.moves.map((m, i) => ({
          color: m.color,
          judgment: (g.analysis?.[i]?.judgment?.name.toLowerCase() as Judgment | undefined) ?? null,
        })),
      )

      // Layer 2: Cherry's own engine.
      const t0 = Date.now()
      const evals = await analyzeGame(game, engines, { depth: DEPTH, nodes: NODES, secondLine: SECOND_LINE })
      const review: GameReview = buildReview(game, evals, book)
      const ours = evals.slice(1).map((e) => e.score)
      const bestAgree = game.moves.filter((_m, i) => g.analysis?.[i]?.best).map((m, i) => ({ m, i }))
      let agree = 0
      let judgedMoves = 0
      game.moves.forEach((_m, i) => {
        const lb = g.analysis?.[i]?.best
        if (!lb) return
        judgedMoves++
        if (review.moves[i].bestMove === lb) agree++
      })
      void bestAgree

      results.push({
        id: g.id,
        url: `https://lichess.org/${g.id}`,
        speed: g.speed,
        ratings: { w: g.players.white.rating ?? null, b: g.players.black.rating ?? null },
        plies: game.moves.length,
        seconds: Math.round((Date.now() - t0) / 100) / 10,
        lichess: {
          accuracy: { w: g.players.white.analysis?.accuracy ?? null, b: g.players.black.analysis?.accuracy ?? null },
          counts: lichessReportedCounts(g),
          marked: lichessMarked,
        },
        formula: { accuracy: { w: round1(formulaAcc.white), b: round1(formulaAcc.black) }, counts: formulaJudg },
        cherry: {
          accuracy: { w: round1(review.accuracy.white), b: round1(review.accuracy.black) },
          counts: review.judgmentCounts,
          classifications: review.counts,
        },
        evals: evalDiffs(ours, theirs),
        bestMoveAgreementOnJudgedMoves: judgedMoves ? Math.round((agree / judgedMoves) * 100) : null,
        perMove: game.moves.map((m, i) => ({
          ply: m.ply,
          san: m.san,
          lichess: theirs[i],
          cherry: ours[i],
          lichessJudgment: g.analysis?.[i]?.judgment?.name ?? null,
          cherryJudgment: review.moves[i].judgment,
          cherryClass: review.moves[i].classification,
        })),
      })
      console.log(
        `[lichess ${n + 1}/${games.length}] ${g.id} acc L ${g.players.white.analysis?.accuracy}/${g.players.black.analysis?.accuracy}` +
          ` formula ${round1(formulaAcc.white)}/${round1(formulaAcc.black)} cherry ${round1(review.accuracy.white)}/${round1(review.accuracy.black)}` +
          ` (${Math.round((Date.now() - t0) / 1000)}s)`,
      )
    }
  } finally {
    engines.forEach((e) => e.dispose())
  }
  return results
}

async function validateChessCom(book: Awaited<ReturnType<typeof loadOpeningBook>>) {
  let games: ChessComGame[]
  if (CC_SAMPLE) {
    games = JSON.parse(readFileSync(CC_SAMPLE_FILE, 'utf8')) as ChessComGame[]
  } else {
    const files = readdirSync('validation/cache').filter((f) => /^cc-\d{4}-\d{2}\.json$/.test(f)).sort().reverse()
    const all: ChessComGame[] = files.flatMap((f) => (JSON.parse(readFileSync(`validation/cache/${f}`, 'utf8')).games as ChessComGame[]).reverse())
    games = all.filter((g) => g.accuracies && g.rules === 'chess' && g.pgn).slice(0, CC_GAMES)
  }
  // Anonymous player groups for stricter cross-validation: each game is assigned
  // to the player who appears most often in the sample (the sampled player).
  // Only integers are stored, never names.
  const names = games.map((g) => {
    const h = parseGame(g.pgn!).headers
    return [h.White ?? '', h.Black ?? ''].map((n) => n.toLowerCase())
  })
  const freq = new Map<string, number>()
  names.flat().forEach((n) => freq.set(n, (freq.get(n) ?? 0) + 1))
  const groupIds = new Map<string, number>()
  const groupOf = (i: number) => {
    const [w, b] = names[i]
    const key = (freq.get(w) ?? 0) >= (freq.get(b) ?? 0) ? w : b
    if (!groupIds.has(key)) groupIds.set(key, groupIds.size)
    return groupIds.get(key)!
  }

  const engines = createNodeEnginePool(POOL, ENGINE === 'full' ? 'single' : 'lite-single')
  const results = []
  try {
    for (const [n, g] of games.entries()) {
      const game = parseGame(g.pgn!)
      const t0 = Date.now()
      const evals = await analyzeGame(game, engines, { depth: DEPTH, nodes: NODES, secondLine: SECOND_LINE })
      const review = buildReview(game, evals, book)
      const group = CC_SAMPLE ? groupOf(n) : null
      const userColor: Color | null = !CC_USER
        ? null
        : g.white.username.toLowerCase() === CC_USER
          ? 'w'
          : g.black.username.toLowerCase() === CC_USER
            ? 'b'
            : null
      results.push({
        url: g.url,
        ...(group == null ? {} : { group }),
        timeClass: g.time_class,
        ratings: { w: g.white.rating ?? null, b: g.black.rating ?? null },
        userColor,
        plies: game.moves.length,
        chesscom: { w: g.accuracies!.white, b: g.accuracies!.black },
        cherry: { w: round1(review.accuracy.white), b: round1(review.accuracy.black) },
        counts: review.counts,
        judgmentCounts: review.judgmentCounts,
        /** Classification of every move, for comparing engine settings move by move. */
        perMove: review.moves.map((m) => m.classification),
        moveStats: (['w', 'b'] as Color[]).reduce(
          (acc, side) => {
            const ms = review.moves.filter((m) => m.move.color === side)
            const accs = ms.map((m) => m.accuracy)
            const worst = ms.reduce((a, b) => (b.accuracy < a.accuracy ? b : a), ms[0])
            const mean = side === 'w' ? review.meanMoveAccuracy.white : review.meanMoveAccuracy.black
            acc[side] = {
              mean: mean == null ? null : Math.round(mean * 100) / 100,
              harmonic: round1(harmonicMean(accs)),
              worst: worst ? `${worst.move.moveNumber}${side === 'w' ? '.' : '...'}${worst.move.san} (${worst.accuracy.toFixed(0)}%)` : null,
            }
            return acc
          },
          {} as Record<Color, { mean: number | null; harmonic: number | null; worst: string | null }>,
        ),
      })
      console.log(
        `[chess.com ${n + 1}/${games.length}] CC ${g.accuracies!.white.toFixed(1)}/${g.accuracies!.black.toFixed(1)}` +
          ` cherry ${round1(review.accuracy.white)}/${round1(review.accuracy.black)} (${Math.round((Date.now() - t0) / 1000)}s)`,
      )
    }
  } finally {
    engines.forEach((e) => e.dispose())
  }
  return results
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const book = await loadOpeningBook()
  const meta = { engine: ENGINE, depth: DEPTH, nodes: NODES ?? null, pool: POOL, multiPv: MULTIPV, secondLine: SECOND_LINE, date: new Date().toISOString().slice(0, 10) }
  console.log(`Validating with Stockfish 19 ${ENGINE}, ${NODES ? `${NODES} nodes` : `depth ${DEPTH}`}, second line ${SECOND_LINE}, ${POOL} engines in parallel`)
  if (ONLY !== 'chesscom') {
    const lichess = await validateLichess(book)
    writeFileSync(`${OUT_DIR}/lichess-${TAG}.json`, JSON.stringify({ meta, games: lichess }, null, 1))
  }
  if (ONLY !== 'lichess') {
    const chesscom = await validateChessCom(book)
    const name = CC_SAMPLE ? `chesscom-sample-${TAG}` : `chesscom-${TAG}`
    writeFileSync(`${OUT_DIR}/${name}.json`, JSON.stringify({ meta, games: chesscom }, null, 1))
  }
}

await main()
