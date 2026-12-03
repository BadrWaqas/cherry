import { describe, expect, it } from 'vitest'
import { chessComEstimate, ESTIMATE_MODELS, type EstimateConfig, type EstimateInput } from '../src/core/accuracy/chessComEstimate'
import { meanMoveAccuracy } from '../src/core/accuracy/accuracy'
import shipped from '../src/config/chessComEstimate.json'

// Hand-made config: estimate = 70 + 10·((mean − 80) / 10) + 5·((rating − 1500) / 1000)
const config: EstimateConfig = {
  model: 'mean+rating',
  coefficients: [70, 10, 5],
  minMoves: 10,
  validRatingRanges: [
    [900, 1200],
    [1200, 1500],
  ],
  calibratedWith: { engine: 'lite', depth: 16, multiPv: 2 },
  crossValidatedMae: 3.2,
  fittedOn: { games: 300, players: 600, date: '2026-12-02' },
}
const base: EstimateInput = {
  meanMoveAccuracy: 85,
  moves: 30,
  rating: 1300,
  ratingIsChessCom: true,
  engine: { strength: 'lite', depth: 16 },
}

describe('Chess.com-style estimate', () => {
  it('applies the configured model', () => {
    expect(chessComEstimate(base, config)).toEqual({ ok: true, value: 70 + 5 - 1, typicalError: 3.2 })
  })

  it('clamps to 0–100', () => {
    const high = chessComEstimate({ ...base, meanMoveAccuracy: 140 }, config)
    expect(high.ok && high.value).toBe(100)
    const low = chessComEstimate({ ...base, meanMoveAccuracy: 0 }, config)
    expect(low.ok && low.value).toBe(0)
  })

  it('is only shown for rating ranges where the fit held up', () => {
    expect(chessComEstimate({ ...base, rating: 1499 }, config).ok).toBe(true)
    expect(chessComEstimate({ ...base, rating: 1500 }, config)).toEqual({ ok: false, reason: 'rating-out-of-range' })
    expect(chessComEstimate({ ...base, rating: 850 }, config)).toEqual({ ok: false, reason: 'rating-out-of-range' })
  })

  it('needs a Chess.com rating', () => {
    expect(chessComEstimate({ ...base, rating: null }, config)).toEqual({ ok: false, reason: 'no-rating' })
    expect(chessComEstimate({ ...base, ratingIsChessCom: false }, config)).toEqual({ ok: false, reason: 'no-rating' })
  })

  it('needs enough moves and the calibrated engine settings', () => {
    expect(chessComEstimate({ ...base, moves: 9 }, config)).toEqual({ ok: false, reason: 'too-few-moves' })
    expect(chessComEstimate({ ...base, moves: 10 }, config).ok).toBe(true)
    expect(chessComEstimate({ ...base, engine: { strength: 'full', depth: 16 } }, config)).toEqual({
      ok: false,
      reason: 'other-engine-settings',
    })
    expect(chessComEstimate({ ...base, engine: { strength: 'lite', depth: 20 } }, config).ok).toBe(false)
  })

  it('only says the game was too short when the estimate would otherwise be shown', () => {
    expect(chessComEstimate({ ...base, moves: 5, rating: null }, config)).toEqual({ ok: false, reason: 'no-rating' })
    expect(chessComEstimate({ ...base, moves: 5, rating: 850 }, config)).toEqual({ ok: false, reason: 'rating-out-of-range' })
    expect(chessComEstimate({ ...base, moves: 5, engine: { strength: 'full', depth: 16 } }, config)).toEqual({
      ok: false,
      reason: 'other-engine-settings',
    })
  })

  it('ships the 20-move minimum from validation/minMovesCheck.ts', () => {
    const shippedConfig = shipped as EstimateConfig
    const input = { ...base, engine: { strength: shippedConfig.calibratedWith.engine, depth: shippedConfig.calibratedWith.depth } }
    expect(shippedConfig.minMoves).toBe(20)
    expect(chessComEstimate({ ...input, moves: 19 }, shippedConfig)).toEqual({ ok: false, reason: 'too-few-moves' })
    expect(chessComEstimate({ ...input, moves: 20 }, shippedConfig).ok).toBe(true)
  })

  it('stays hidden until a fit exists', () => {
    expect(chessComEstimate(base, { ...config, coefficients: [] })).toEqual({ ok: false, reason: 'not-fitted' })
    expect(chessComEstimate(base, { ...config, validRatingRanges: [] })).toEqual({ ok: false, reason: 'not-fitted' })
  })

  it('ships a config the app understands', () => {
    const model = ESTIMATE_MODELS.find((m) => m.id === shipped.model)
    expect(model).toBeDefined()
    if ((shipped.coefficients as number[]).length) {
      expect(shipped.coefficients).toHaveLength(model!.features({ mean: 80, rating: 1500 }).length)
    }
    for (const [lo, hi] of shipped.validRatingRanges as number[][]) expect(lo).toBeLessThan(hi)
  })
})

describe('meanMoveAccuracy', () => {
  it('is the plain average, so one bad move only moves it a little', () => {
    expect(meanMoveAccuracy([])).toBeNull()
    expect(meanMoveAccuracy([90, 90, 90, 0])).toBe(67.5)
  })
})
