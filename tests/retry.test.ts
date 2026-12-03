/**
 * Retry the move: building attempts, judging them like review moves, and the
 * practice score. The last block checks attempts with the real engine.
 */
import { afterAll, describe, expect, it } from 'vitest'
import { parseGame } from '../src/core/chess/pgn'
import { cp, mate, type Score } from '../src/core/eval/score'
import { createOpeningBook } from '../src/core/openings/book'
import { buildReview, type PositionEvalInput } from '../src/core/review/buildReview'
import {
  canRetry,
  checkAttempt,
  hintSquare,
  judgeAttempt,
  makeAttempt,
  needsPromotion,
  practiceScore,
  practiceTargets,
  targetFromEvals,
  targetFromReview,
  type EvaluateAfter,
} from '../src/core/retry/retry'
import { analyzeGame, analysePosition, QUICK_DEPTH } from '../src/engine/analyzeGame'
import { createNodeEngine } from '../validation/nodeEngine'

/** 3... Nf6?? allows Qxf7#; the engine prefers 3... g6. */
const PGN = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#'

function handReview() {
  const game = parseGame(PGN)
  const evals: [Score, string | null][] = [
    [cp(30), 'e2e4'],
    [cp(30), 'e7e5'],
    [cp(30), 'g1f3'],
    [cp(30), 'g8f6'],
    [cp(40), 'g7g6'],
    [cp(40), 'g7g6'],
    [mate(1), 'h5f7'],
    [{ kind: 'checkmate', winner: 'w' }, null],
  ]
  const input: PositionEvalInput[] = evals.map(([score, best], index) => ({ index, score, lines: best ? [{ score, pv: [best] }] : [], bestMove: best, depth: 16 }))
  return buildReview(game, input, null)
}

describe('retry targets', () => {
  const review = handReview()

  it('offers Mistakes, Misses and Blunders, and Inaccuracies when asked', () => {
    expect(canRetry('blunder')).toBe(true)
    expect(canRetry('miss')).toBe(true)
    expect(canRetry('inaccuracy')).toBe(true)
    expect(canRetry('inaccuracy', false)).toBe(false)
    expect(canRetry('good')).toBe(false)
  })

  it('takes the review’s evals around the move', () => {
    const t = targetFromReview(review, 6, 16, 'g1')
    expect(t).toMatchObject({ id: 'g1:6', ply: 6, color: 'b', depth: 16, played: { san: 'Nf6', uci: 'g8f6', classification: 'blunder', label: '3… Nf6' } })
    expect(t.before.bestMove).toBe('g7g6')
    expect(t.afterPlayed).toEqual(mate(1))
    expect(hintSquare(t)).toBe('g7')
  })

  it('lists one side’s moves to practise, in order', () => {
    expect(practiceTargets(review, 'b', 16).map((t) => t.ply)).toEqual([6])
    expect(practiceTargets(review, 'w', 16)).toEqual([])
  })
})

describe('targets from evals', () => {
  it('match the targets built from the full review, move for move', async () => {
    const { readFileSync } = await import('node:fs')
    const book = createOpeningBook(JSON.parse(readFileSync('src/data/openings.json', 'utf8')))
    const game = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. Nxe5 Qg5 5. Nxf7 Qxg2 6. Rf1 Qxe4+ 7. Be2 Nf3#')
    // Varied evals so judgments differ from move to move.
    const evals: PositionEvalInput[] = game.positions.map((p, index) => {
      const score: Score = p.terminal ? { kind: 'checkmate', winner: 'b' } : cp([20, 25, 30, 30, 35, -40, 200, -150, 300, -900, -700, -1200, -1500, -2000][index] ?? 0)
      const best = game.moves[index] && index % 3 === 0 ? game.moves[index].uci : null
      return { index, score, lines: best ? [{ score, pv: [best] }] : [], bestMove: best, depth: 12 }
    })
    const review = buildReview(game, evals, book)
    for (const m of review.moves) {
      expect(targetFromEvals(game, evals, book, m.ply, m.classification, 12, 'g')).toEqual(targetFromReview(review, m.ply, 12, 'g'))
    }
  })
})

describe('attempts', () => {
  const review = handReview()
  const target = targetFromReview(review, 6, 16)

  it('plays legal moves in the position before, and refuses illegal ones', () => {
    const a = makeAttempt(target, 'g7', 'g6')!
    expect(a.move).toMatchObject({ ply: 6, moveNumber: 3, color: 'b', san: 'g6', uci: 'g7g6' })
    expect(a.move.fenBefore).toBe(review.game.moves[5].fenBefore)
    expect(a.branch.moves).toHaveLength(6)
    expect(a.branch.positions).toHaveLength(7)
    expect(a.branch.positions[6].fen).toBe(a.move.fenAfter)
    expect(makeAttempt(target, 'g7', 'g4')).toBeNull()
    expect(makeAttempt(target, 'e1', 'e2')).toBeNull() // not Black's piece
  })

  it('marks game-ending attempts as terminal', () => {
    const game = parseGame('1. f3 e5 2. g4 Nc6')
    const r = buildReview(
      game,
      game.positions.map((_, index) => ({ index, score: cp(0), lines: [], bestMove: null, depth: 12 })),
      null,
    )
    // Retry Black's 2... Nc6: Qh4 is mate.
    const a = makeAttempt(targetFromReview(r, 4, 12), 'd8', 'h4')!
    expect(a.branch.positions[4].terminal).toEqual({ kind: 'checkmate', winner: 'b' })
  })

  it('knows when a move needs a promotion piece', () => {
    const fen = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1'
    expect(needsPromotion(fen, 'e7', 'e8')).toBe(true)
    expect(needsPromotion(fen, 'e1', 'e2')).toBe(false)
    expect(needsPromotion(fen, 'e7', 'd8')).toBe(false) // not a legal move
  })

  it('judges attempts exactly like review moves', () => {
    const best = makeAttempt(target, 'g7', 'g6')!
    expect(judgeAttempt(target, best.move, cp(40), false)).toMatchObject({ classification: 'best', correct: true, isEngineBest: true, isPlayed: false })
    const ok = makeAttempt(target, 'd8', 'e7')!
    expect(judgeAttempt(target, ok.move, cp(10), false)).toMatchObject({ correct: true })
    const bad = makeAttempt(target, 'a7', 'a6')!
    expect(judgeAttempt(target, bad.move, mate(1), false)).toMatchObject({ classification: 'blunder', correct: false })
  })

  it('reuses the review for the move played, and asks the engine otherwise', async () => {
    const asked: number[] = []
    const evaluate: EvaluateAfter = async (_branch, index, depth) => {
      asked.push(index, depth)
      return cp(35)
    }
    const played = await checkAttempt(target, makeAttempt(target, 'g8', 'f6')!, evaluate, null)
    expect(played).toMatchObject({ classification: 'blunder', correct: false, isPlayed: true })
    expect(asked).toEqual([])
    const other = await checkAttempt(target, makeAttempt(target, 'g7', 'g6')!, evaluate, null)
    expect(other.correct).toBe(true)
    expect(asked).toEqual([6, 16])
  })

  it('labels a book reply Book when every earlier move was book', async () => {
    const r = handReview()
    const t = { ...targetFromReview(r, 6, 16), inBook: true }
    const a = makeAttempt(t, 'g7', 'g6')!
    const book = createOpeningBook({ names: [], book: [a.move.fenAfter.split(' ').slice(0, 4).join(' ')] })
    const result = await checkAttempt(t, a, async () => cp(40), book)
    expect(result).toMatchObject({ classification: 'book', correct: true })
  })
})

describe('practice score', () => {
  it('counts found moves, with and without a hint', () => {
    expect(practiceScore(['found', 'shown', 'found-with-hint', 'skipped', undefined])).toEqual({ found: 2, total: 5, withHint: 1 })
  })
})

describe('with the engine', () => {
  const engine = createNodeEngine()
  afterAll(() => engine.dispose())
  const evaluate: EvaluateAfter = async (branch, index, depth, signal) =>
    (await analysePosition(branch, index, engine, { depth, secondLine: 'none', signal })).score

  it('accepts the defences to Qxf7# and rejects moves that allow it', async () => {
    const game = parseGame(PGN)
    const evals = await analyzeGame(game, engine, { depth: QUICK_DEPTH, secondLine: 'none' })
    const review = buildReview(game, evals, null)
    expect(review.moves[5].classification).toBe('blunder')
    const target = targetFromReview(review, 6, QUICK_DEPTH)
    const tryMove = (from: string, to: string) => checkAttempt(target, makeAttempt(target, from, to)!, evaluate, null)

    const g6 = await tryMove('g7', 'g6')
    expect(g6.correct).toBe(true)
    expect(['best', 'excellent', 'good', 'great']).toContain(g6.classification)
    expect((await tryMove('d8', 'e7')).correct).toBe(true)

    const a6 = await tryMove('a7', 'a6')
    expect(a6).toMatchObject({ classification: 'blunder', correct: false })
    expect(a6.facts.allowsMateIn).toBe(1)

    // The engine's own best move is always correct.
    const [from, to] = [target.before.bestMove!.slice(0, 2), target.before.bestMove!.slice(2, 4)]
    expect(await tryMove(from, to)).toMatchObject({ correct: true, isEngineBest: true })
  }, 60_000)
})
