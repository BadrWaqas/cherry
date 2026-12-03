import { describe, expect, it } from 'vitest'
import { parseGame } from '../src/core/chess/pgn'
import { checkmate, cp, mate, type Score } from '../src/core/eval/score'
import { buildReview, type PositionEvalInput } from '../src/core/review/buildReview'
import { finalPassOrder, progressiveReview } from '../src/core/review/progressive'
import { engineCount } from '../src/engine/engineCount'
import { loadSavedEvals, MAX_SAVED, memoryStore, reviewCacheKey, saveEvals } from '../src/ui/reviewCache'

const game = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
const best = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g7g6', 'h5f7', null]
const evalsFrom = (scores: Score[]): PositionEvalInput[] =>
  scores.map((score, i) => ({ index: i, score, lines: best[i] ? [{ score, pv: [best[i]!] }] : [], bestMove: best[i], depth: 16 }))

// Quick pass: rough evals that call 3...Nf6 only an inaccuracy.
const quickEvals = evalsFrom([cp(25), cp(30), cp(25), cp(-30), cp(-25), cp(-30), cp(60), checkmate('w')])
// Final pass: 3...Nf6 allows mate in one (a blunder).
const finalEvals = evalsFrom([cp(25), cp(30), cp(25), cp(-30), cp(-25), cp(-30), mate(1), checkmate('w')])
const quick = buildReview(game, quickEvals, null)
const final = buildReview(game, finalEvals, null)

describe('progressive review', () => {
  it('starts as the quick review with every move marked provisional', () => {
    const r = progressiveReview(game, quick, [], null)
    expect(r.provisional).toBe(true)
    expect(r.moves.every((m) => m.provisional)).toBe(true)
    expect(r.moves.map((m) => m.classification)).toEqual(quick.moves.map((m) => m.classification))
    expect(r.accuracy).toEqual(quick.accuracy)
  })

  it('switches a move to its final label only once both of its positions are final', () => {
    const partial: (PositionEvalInput | undefined)[] = []
    partial[6] = finalEvals[6] // the position after 3...Nf6 is final, the one before isn't yet
    const r = progressiveReview(game, quick, partial, null)
    const nf6 = r.moves[5]
    expect(nf6.provisional).toBe(true)
    expect(nf6.classification).toBe(quick.moves[5].classification)
    // ...but the graph already shows the newest eval of every position.
    expect(r.whiteWin[6]).toBe(final.whiteWin[6])

    partial[5] = finalEvals[5]
    const later = progressiveReview(game, quick, partial, null)
    expect(later.moves[5].provisional).toBeFalsy()
    expect(later.moves[5].classification).toBe(final.moves[5].classification)
    expect(later.counts.b.blunder).toBe(1)
  })

  it('ends exactly equal to the final review', () => {
    expect(progressiveReview(game, quick, finalEvals, null)).toEqual(final)
  })

  it('refines the key moments first, then the whole game in order', () => {
    const order = finalPassOrder(final)
    const firstKey = final.keyMoments[0].ply
    expect(order.slice(0, 2)).toEqual([firstKey - 1, firstKey])
    expect([...order].sort((a, b) => a - b)).toEqual(game.positions.map((_, i) => i))
  })
})

describe('saved reviews', () => {
  const settings = { depth: 16, strength: 'lite' as const }

  it('keys saves by game, engine settings and analysis version', () => {
    const key = reviewCacheKey(game, settings)
    expect(key).toContain('e2e4 e7e5')
    expect(reviewCacheKey(game, { ...settings, depth: 18 })).not.toBe(key)
    expect(reviewCacheKey(game, { ...settings, strength: 'full' })).not.toBe(key)
    expect(reviewCacheKey(parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7#'), settings)).toBe(key)
    expect(reviewCacheKey(parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6'), settings)).not.toBe(key)
  })

  it('keeps the finished review’s key as it was, and gives quick passes their own', () => {
    const final = reviewCacheKey(game, settings)
    expect(final).toBe(`v2|lite|d16|${game.startFen}|${game.moves.map((m) => m.uci).join(' ')}`)
    const quick = reviewCacheKey(game, settings, 'quick')
    expect(quick).toBe(`v2|quick|lite|d12|${game.startFen}|${game.moves.map((m) => m.uci).join(' ')}`)
    // Quick passes don't depend on the chosen depth, and never collide with a depth-12 review.
    expect(reviewCacheKey(game, { ...settings, depth: 20 }, 'quick')).toBe(quick)
    expect(reviewCacheKey(game, { ...settings, depth: 12 })).not.toBe(quick)
  })

  it('returns what was saved for the same game and settings only', async () => {
    const store = memoryStore()
    await saveEvals(store, game, settings, finalEvals)
    expect(await loadSavedEvals(store, game, settings)).toEqual(finalEvals)
    expect(await loadSavedEvals(store, game, { ...settings, depth: 20 })).toBeNull()
    await store.clear()
    expect(await loadSavedEvals(store, game, settings)).toBeNull()
  })

  it('ignores saves that do not fit the game, and storage errors', async () => {
    const store = memoryStore()
    await store.put(reviewCacheKey(game, settings), finalEvals.slice(0, 3))
    expect(await loadSavedEvals(store, game, settings)).toBeNull()
    const broken = { get: () => Promise.reject(new Error('quota')), put: () => Promise.reject(new Error('quota')), clear: async () => {} }
    expect(await loadSavedEvals(broken, game, settings)).toBeNull()
    await expect(saveEvals(broken, game, settings, finalEvals)).resolves.toBeUndefined()
  })

  it('keeps only the newest saves', async () => {
    const store = memoryStore(2)
    for (const k of ['a', 'b', 'c']) await store.put(k, finalEvals)
    expect(await store.get('a')).toBeNull()
    expect(await store.get('c')).not.toBeNull()
    expect(MAX_SAVED).toBeGreaterThan(50)
  })
})

describe('engine count', () => {
  it('runs at most 4 engines on phones, 6 on desktops, 2 for the full network, and leaves a core free', () => {
    expect(engineCount('lite', 8, true)).toBe(4) // Galaxy A54: 4 fast + 4 slow cores
    expect(engineCount('lite', 4, true)).toBe(3)
    expect(engineCount('lite', 12, false)).toBe(6)
    expect(engineCount('lite', 4, false)).toBe(3)
    expect(engineCount('full', 12, false)).toBe(2)
    expect(engineCount('lite', 1, false)).toBe(1)
  })
})
