import { describe, expect, it } from 'vitest'
import { cappedCp, checkmate, cp, formatScore, fromEngineScore, fromTerminal, mate } from '../src/core/eval/score'
import { winPercent, winPercentFor, winningChances } from '../src/core/eval/winPercent'
import { gameAccuracy, harmonicMean, moveAccuracy, standardDeviation, weightedMean } from '../src/core/accuracy/accuracy'

describe('engine score normalisation', () => {
  it('flips scores to White POV when Black is to move', () => {
    expect(fromEngineScore({ cp: 35 }, 'w')).toEqual(cp(35))
    expect(fromEngineScore({ cp: 35 }, 'b')).toEqual(cp(-35))
    expect(fromEngineScore({ mate: 3 }, 'b')).toEqual(mate(-3))
    expect(fromEngineScore({ mate: -2 }, 'b')).toEqual(mate(2))
  })

  it('treats "mate 0" as checkmate of the side to move', () => {
    expect(fromEngineScore({ mate: 0 }, 'w')).toEqual(checkmate('b'))
    expect(fromEngineScore({ mate: 0 }, 'b')).toEqual(checkmate('w'))
  })

  it('maps terminal positions to scores', () => {
    expect(fromTerminal({ kind: 'checkmate', winner: 'w' })).toEqual(checkmate('w'))
    expect(fromTerminal({ kind: 'draw', reason: 'stalemate' })).toEqual(cp(0))
  })

  it('caps centipawns and maps mates to ±1000 like Lichess forceAsCp', () => {
    expect(cappedCp(cp(250))).toBe(250)
    expect(cappedCp(cp(4321))).toBe(1000)
    expect(cappedCp(cp(-4321))).toBe(-1000)
    expect(cappedCp(mate(1))).toBe(1000)
    expect(cappedCp(mate(-12))).toBe(-1000)
    expect(cappedCp(checkmate('b'))).toBe(-1000)
  })

  it('formats scores for display', () => {
    expect(formatScore(cp(123))).toBe('+1.23')
    expect(formatScore(cp(-50))).toBe('-0.50')
    expect(formatScore(mate(-3))).toBe('-M3')
    expect(formatScore(checkmate('w'))).toBe('1-0')
  })
})

describe('win%', () => {
  it('matches the Lichess curve at reference points', () => {
    expect(winPercent(cp(0))).toBe(50)
    expect(winPercent(cp(100))).toBeCloseTo(59.1026, 3)
    expect(winPercent(cp(-100))).toBeCloseTo(40.8974, 3)
    expect(winPercent(cp(300))).toBeCloseTo(75.1126, 3)
    expect(winPercent(cp(1000))).toBeCloseTo(97.5447, 3)
  })

  it('caps at ±1000cp, so huge advantages and mates share the same win%', () => {
    expect(winPercent(cp(5000))).toBe(winPercent(cp(1000)))
    expect(winPercent(mate(7))).toBe(winPercent(cp(1000)))
    expect(winPercent(checkmate('w'))).toBe(winPercent(cp(1000)))
    expect(winPercent(mate(-1))).toBeCloseTo(100 - winPercent(cp(1000)), 10)
  })

  it('is symmetric between the two sides', () => {
    expect(winPercent(cp(-240))).toBeCloseTo(100 - winPercent(cp(240)), 10)
    expect(winPercentFor(70, 'b')).toBe(30)
    expect(winPercentFor(70, 'w')).toBe(70)
  })

  it('leaves winningChances uncapped (used by Lichess move judgments)', () => {
    expect(winningChances(1500)).toBeGreaterThan(winningChances(1000))
    expect(winningChances(100000)).toBe(1)
  })
})

describe('move accuracy', () => {
  it('is 100 when no win% is lost (or win% goes up)', () => {
    expect(moveAccuracy(50, 50)).toBe(100)
    expect(moveAccuracy(50, 60)).toBe(100)
    expect(moveAccuracy(50, 49.9999)).toBe(100) // clamped after the +1 bonus
  })

  it('matches the Lichess curve at reference points', () => {
    expect(moveAccuracy(50, 45)).toBeCloseTo(80.8153, 3)
    expect(moveAccuracy(50, 40)).toBeCloseTo(64.5798, 3)
    expect(moveAccuracy(50, 35)).toBeCloseTo(51.5208, 3)
    expect(moveAccuracy(80, 20)).toBeCloseTo(5.3993, 3)
  })

  it('never goes below 0', () => {
    expect(moveAccuracy(97.5, 2.5)).toBe(0)
    expect(moveAccuracy(100, 0)).toBe(0)
  })
})

describe('statistics helpers', () => {
  it('uses population standard deviation', () => {
    expect(standardDeviation([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2)
  })
  it('floors values at 1 in the harmonic mean (no division by zero)', () => {
    expect(harmonicMean([0, 100])).toBeCloseTo(2 / (1 + 0.01), 10)
    expect(harmonicMean([50, 50])).toBe(50)
  })
  it('returns null for a zero total weight', () => {
    expect(weightedMean([[80, 0]])).toBeNull()
    expect(weightedMean([[80, 1], [40, 3]])).toBe(50)
  })
})

describe('game accuracy', () => {
  it('gives 100% to both sides when no move loses win%', () => {
    const acc = gameAccuracy([20, 20, 20, 20, 20, 20, 20, 20], 'w')
    expect(acc.white).toBe(100)
    expect(acc.black).toBe(100)
  })

  it('charges a lost-advantage move to the player who made it', () => {
    // Black's only move drops Black from 50% to ~24.9% (0 → +300 for White).
    const acc = gameAccuracy([0, 0, 300], 'w')
    expect(acc.white).toBe(100)
    expect(acc.black).toBeCloseTo(moveAccuracy(50, 100 - winPercent(cp(300))), 10)
  })

  it('assigns moves to the right colour when Black moves first', () => {
    const acc = gameAccuracy([0, 300, 300], 'b')
    // Ply 1 is Black's move from 0 to +300: Black loses ~25 win%.
    expect(acc.black).toBeCloseTo(moveAccuracy(50, 100 - winPercent(cp(300))), 10)
    expect(acc.white).toBe(100)
  })

  it('returns null for a player with no moves', () => {
    expect(gameAccuracy([0, 30], 'w')).toEqual({ white: 100, black: null })
  })

  it('skips moves next to a missing evaluation', () => {
    const acc = gameAccuracy([0, null, 0, 0], 'w')
    expect(acc.white).toBe(100)
    expect(acc.black).toBeNull() // the only black move touches the null
  })

  it('weights moves in volatile stretches more heavily', () => {
    // White makes a small slip in a calm stretch (ply 1) and a big blunder in
    // a wild stretch (ply 11). With volatility weights the blunder counts for
    // more than in a plain average, so the weighted result is lower.
    const cps = [0, -60, -60, -60, -60, -60, -60, -60, -60, -60, -60, -700, 400, -300, -300, -300]
    const acc = gameAccuracy(cps, 'w')
    const wins = cps.map((c) => winPercent(cp(c)))
    const whiteMoves: number[] = []
    for (let i = 0; i + 1 < wins.length; i += 2) whiteMoves.push(moveAccuracy(wins[i], wins[i + 1]))
    const arithmetic = whiteMoves.reduce((a, b) => a + b, 0) / whiteMoves.length
    const unweighted = (arithmetic + harmonicMean(whiteMoves)) / 2
    expect(acc.white).toBeLessThan(unweighted)
    expect(acc.white).toBeGreaterThan(0)
  })

  it('treats mates as ±1000cp (callers pass cappedCp values)', () => {
    const acc = gameAccuracy([cappedCp(cp(0)), cappedCp(mate(-3)), cappedCp(checkmate('b'))], 'w')
    expect(acc.black).toBe(100)
    expect(acc.white).toBeCloseTo(moveAccuracy(50, winPercent(mate(-3))), 10)
  })
})
