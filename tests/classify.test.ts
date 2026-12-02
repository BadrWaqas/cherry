import { describe, expect, it } from 'vitest'
import { parseGame } from '../src/core/chess/pgn'
import { detectSacrifice, hangingMaterial, materialBalance, staticExchange } from '../src/core/chess/material'
import { classifyMove, type ClassifyInput } from '../src/core/classify/classify'
import { lichessJudgment } from '../src/core/classify/judgment'
import { checkmate, cp, mate, type Score } from '../src/core/eval/score'
import { buildReview, type PositionEvalInput } from '../src/core/review/buildReview'
import { Chess } from 'chess.js'
import type { GameMove } from '../src/core/types'

/** Last move of a PGN, for building classifier inputs on real positions. */
function lastMove(pgn: string): GameMove {
  return parseGame(pgn).moves.at(-1)!
}
function nthMove(pgn: string, ply: number): GameMove {
  return parseGame(pgn).moves[ply - 1]
}

function input(over: Partial<ClassifyInput> & { move: GameMove; before: Score; after: Score }): ClassifyInput {
  return { bestMove: 'a1a1', secondBest: null, isBook: false, previous: null, ...over }
}

describe('Lichess judgments', () => {
  // From equality the thresholds fall at ≈ 54.5 / 110.1 / 168.1 centipawns lost.
  it('uses 0.1 / 0.2 / 0.3 winning-chance thresholds for White', () => {
    expect(lichessJudgment(cp(0), cp(-50), 'w', false)).toBeNull()
    expect(lichessJudgment(cp(0), cp(-60), 'w', false)).toBe('inaccuracy')
    expect(lichessJudgment(cp(0), cp(-120), 'w', false)).toBe('mistake')
    expect(lichessJudgment(cp(0), cp(-200), 'w', false)).toBe('blunder')
  })

  it('mirrors the thresholds for Black', () => {
    expect(lichessJudgment(cp(0), cp(50), 'b', false)).toBeNull()
    expect(lichessJudgment(cp(0), cp(60), 'b', false)).toBe('inaccuracy')
    expect(lichessJudgment(cp(0), cp(200), 'b', false)).toBe('blunder')
    // A drop for White is a gain for Black: never judged.
    expect(lichessJudgment(cp(0), cp(-500), 'b', false)).toBeNull()
  })

  it('never judges the engine’s own best move', () => {
    expect(lichessJudgment(cp(0), cp(-500), 'w', true)).toBeNull()
  })

  it('uses uncapped centipawns, like Lichess', () => {
    // Capped at ±1000 this would be a 0.09 drop (no judgment); uncapped it is 0.14.
    expect(lichessJudgment(cp(3000), cp(700), 'w', false)).toBe('inaccuracy')
    expect(lichessJudgment(cp(1500), cp(1000), 'w', false)).toBeNull()
  })

  it('judges lost mates by how much advantage remains', () => {
    expect(lichessJudgment(mate(3), cp(1200), 'w', false)).toBe('inaccuracy')
    expect(lichessJudgment(mate(3), cp(800), 'w', false)).toBe('mistake')
    expect(lichessJudgment(mate(3), cp(300), 'w', false)).toBe('blunder')
    expect(lichessJudgment(mate(3), mate(-2), 'w', false)).toBe('blunder')
    expect(lichessJudgment(mate(-3), cp(-300), 'b', false)).toBe('blunder') // Black had mate
  })

  it('judges walking into mate by how bad things already were', () => {
    expect(lichessJudgment(cp(-1000), mate(-4), 'w', false)).toBe('inaccuracy')
    expect(lichessJudgment(cp(-800), mate(-4), 'w', false)).toBe('mistake')
    expect(lichessJudgment(cp(0), mate(-4), 'w', false)).toBe('blunder')
    expect(lichessJudgment(cp(0), mate(4), 'b', false)).toBe('blunder')
  })

  it('does not judge slower mates, delivering mate, or escaping mate', () => {
    expect(lichessJudgment(mate(3), mate(5), 'w', false)).toBeNull()
    expect(lichessJudgment(mate(1), checkmate('w'), 'w', false)).toBeNull()
    expect(lichessJudgment(mate(-3), mate(-1), 'w', false)).toBeNull()
    expect(lichessJudgment(mate(-3), cp(-200), 'w', false)).toBeNull()
  })
})

describe('material and sacrifice detection', () => {
  it('counts material from each side', () => {
    expect(materialBalance('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'w')).toBe(0)
    expect(materialBalance('4k3/8/8/8/8/8/8/3QK3 w - - 0 1', 'b')).toBe(-9)
  })

  it('runs a static exchange with the least valuable attacker first', () => {
    // d5 attacked by a pawn and a knight, defended by one pawn: exd5 exd5 Nxd5 nets +1.
    expect(staticExchange(new Chess('4k3/8/4p3/3p4/4P3/2N5/8/4K3 w - - 0 1'), 'd5')).toBe(1)
    // With only the pawn attacking it is an even trade (0).
    expect(staticExchange(new Chess('4k3/8/4p3/3p4/4P3/8/8/4K3 w - - 0 1'), 'd5')).toBe(0)
    expect(staticExchange(new Chess('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1'), 'd5')).toBe(9)
  })

  it('reports newly hanging pieces', () => {
    const hanging = hangingMaterial('4k3/8/8/3q4/4P3/8/8/4K3 w - - 0 1', 'b')
    expect(hanging.get('d5')).toBe(9)
  })

  it('flags a bishop sacrifice on f7', () => {
    const m = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf7+')
    expect(detectSacrifice(m.fenBefore, m.fenAfter, m)).toEqual({ amount: 2, square: 'f7' })
  })

  it('flags leaving the queen en prise (Legall’s mate)', () => {
    // Bxd1 wins the queen (9) but White recaptures the bishop (3); Nxe5 won a pawn (1).
    const m = lastMove('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5')
    expect(detectSacrifice(m.fenBefore, m.fenAfter, m)).toEqual({ amount: 5, square: 'd1' })
  })

  it('does not flag a piece that was already lost (desperado)', () => {
    const m = lastMove('1. e4 e5 2. Nf3 Nc6 3. Ng5 h6 4. Nxf7')
    expect(detectSacrifice(m.fenBefore, m.fenAfter, m)).toBeNull()
  })

  it('does not flag an even trade', () => {
    const m = lastMove('1. d4 e5 2. dxe5 d6 3. exd6 Qxd6 4. Qxd6')
    expect(detectSacrifice(m.fenBefore, m.fenAfter, m)).toBeNull()
  })

  it('credits promotion gains, so promoting into a capture is not a big sacrifice', () => {
    const m = lastMove('[SetUp "1"]\n[FEN "4r2k/5P2/8/8/8/8/8/6K1 w - - 0 1"]\n\n1. f8=Q+')
    const sac = detectSacrifice(m.fenBefore, m.fenAfter, m)
    expect(sac?.amount ?? 0).toBeLessThan(2)
  })
})

describe('classifyMove', () => {
  const e4 = lastMove('1. e4')

  it('labels opening-book moves as Book regardless of eval', () => {
    const r = classifyMove(input({ move: e4, before: cp(30), after: cp(-200), isBook: true }))
    expect(r.classification).toBe('book')
    expect(r.judgment).toBe('blunder') // the Lichess judgment is still reported
  })

  it('labels the engine’s move Best even if the next eval jitters down', () => {
    const r = classifyMove(input({ move: e4, before: cp(40), after: cp(25), bestMove: 'e2e4' }))
    expect(r.classification).toBe('best')
    expect(r.facts.loss).toBe(0)
  })

  it('uses Excellent / Good bands below the inaccuracy threshold', () => {
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(29) })).classification).toBe('best')
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(15) })).classification).toBe('excellent')
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(-10) })).classification).toBe('good')
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(-40) })).classification).toBe('inaccuracy')
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(-100) })).classification).toBe('mistake')
    expect(classifyMove(input({ move: e4, before: cp(30), after: cp(-250) })).classification).toBe('blunder')
  })

  it('labels failing to punish an opponent’s mistake as a Miss', () => {
    const prev = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4')
    const move = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. O-O')
    const r = classifyMove(
      input({ move, before: cp(300), after: cp(150), previous: { move: prev, judgment: 'mistake' } }),
    )
    expect(r.judgment).toBe('mistake')
    expect(r.classification).toBe('miss')
  })

  it('keeps Blunder even when it was also a missed chance', () => {
    const prev = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4')
    const move = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4 4. O-O')
    const r = classifyMove(input({ move, before: cp(400), after: cp(-100), previous: { move: prev, judgment: 'blunder' } }))
    expect(r.classification).toBe('blunder')
  })

  it('labels a missed forced mate as a Miss and records it', () => {
    const r = classifyMove(input({ move: e4, before: mate(2), after: cp(1100) }))
    expect(r.classification).toBe('miss')
    expect(r.facts.missedMateIn).toBe(2)
  })

  it('records an allowed mate on a blunder', () => {
    const r = classifyMove(input({ move: e4, before: cp(0), after: mate(-3) }))
    expect(r.classification).toBe('blunder')
    expect(r.facts.allowsMateIn).toBe(3)
  })

  it('labels the only good move as Great', () => {
    const move = nthMove('1. e4 e5 2. Nf3 Nc6', 4)
    const r = classifyMove(input({ move, before: cp(-20), after: cp(-20), bestMove: 'b8c6', secondBest: cp(250) }))
    expect(r.classification).toBe('great')
  })

  it('does not call a plain recapture Great', () => {
    const prev = nthMove('1. e4 d5 2. exd5 Qxd5', 3)
    const move = nthMove('1. e4 d5 2. exd5 Qxd5', 4)
    const r = classifyMove(
      input({ move, before: cp(30), after: cp(30), bestMove: 'd8d5', secondBest: cp(300), previous: { move: prev, judgment: null } }),
    )
    expect(r.classification).toBe('best')
  })

  it('does not call it Great when the second-best move is also winning', () => {
    const r = classifyMove(input({ move: e4, before: cp(900), after: cp(900), bestMove: 'e2e4', secondBest: cp(400) }))
    expect(r.classification).toBe('best')
  })

  it('does not call delivering mate in one Great', () => {
    const move = lastMove('1. f3 e5 2. g4 Qh4#')
    const r = classifyMove(input({ move, before: mate(-1), after: checkmate('b'), bestMove: 'd8h4', secondBest: cp(-100) }))
    expect(r.classification).toBe('best')
    expect(r.facts.deliversMate).toBe(true)
  })

  it('labels a sound sacrifice that is best as Brilliant', () => {
    const move = lastMove('1. e4 e5 2. Nf3 d6 3. Bc4 Bg4 4. Nc3 g6 5. Nxe5')
    const r = classifyMove(input({ move, before: cp(150), after: cp(400), bestMove: 'f3e5', secondBest: cp(60) }))
    expect(r.classification).toBe('brilliant')
    expect(r.facts.sacrifice?.amount).toBe(5)
  })

  it('does not call an unsound sacrifice Brilliant', () => {
    const move = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf7+')
    const r = classifyMove(input({ move, before: cp(30), after: cp(-150), secondBest: cp(30) }))
    expect(r.classification).toBe('blunder')
  })

  it('does not call a sacrifice Brilliant when the mover stays worse', () => {
    const move = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf7+')
    const r = classifyMove(input({ move, before: cp(-200), after: cp(-200), bestMove: 'c4f7', secondBest: cp(-260) }))
    expect(r.classification).not.toBe('brilliant')
  })

  it('does not call a sacrifice Brilliant when everything already wins', () => {
    const move = lastMove('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Bxf7+')
    const r = classifyMove(input({ move, before: mate(4), after: mate(3), bestMove: 'c4f7', secondBest: mate(6) }))
    expect(r.classification).toBe('best')
  })

  it('handles Black moves symmetrically', () => {
    const move = nthMove('1. e4 e5', 2)
    expect(classifyMove(input({ move, before: cp(30), after: cp(250) })).classification).toBe('blunder')
    expect(classifyMove(input({ move, before: cp(30), after: cp(45) })).classification).toBe('excellent')
  })
})

describe('buildReview', () => {
  it('combines classifications, counts, accuracy and key moments', () => {
    const game = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    const s: Score[] = [cp(25), cp(30), cp(25), cp(-30), cp(-25), cp(-30), mate(1), checkmate('w')]
    const best = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g7g6', 'h5f7', null]
    const evals: PositionEvalInput[] = s.map((score, i) => ({
      index: i,
      score,
      lines: best[i] ? [{ score, pv: [best[i]!] }] : [],
      bestMove: best[i],
      depth: 12,
    }))
    const review = buildReview(game, evals, null)
    expect(review.moves.map((m) => m.classification)).toEqual([
      'best', // e4
      'best', // e5: not the engine's move, but the eval doesn't drop
      'inaccuracy', // Qh5: +0.25 → −0.30
      'best', // Nc6
      'best', // Bc4
      'blunder', // Nf6?? allows mate in 1
      'best', // Qxf7#
    ])
    expect(review.counts.w.inaccuracy).toBe(1)
    expect(review.counts.b.blunder).toBe(1)
    expect(review.judgmentCounts.b).toEqual({ inaccuracy: 0, mistake: 0, blunder: 1 })
    expect(review.moves[5].facts.allowsMateIn).toBe(1)
    expect(review.moves[6].facts.deliversMate).toBe(true)
    expect(review.accuracy.white).toBeGreaterThan(review.accuracy.black!)
    expect(review.whiteWin).toHaveLength(8)
    expect(review.keyMoments.map((k) => k.ply)).toContain(6)
    expect(review.moves[2].bestMoveSan).toBe('Nf3')
  })

  it('refuses mismatched evaluation counts', () => {
    const game = parseGame('1. e4 *')
    expect(() => buildReview(game, [], null)).toThrow(/Expected 2/)
  })
})
