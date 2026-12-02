/**
 * Regression test against real Lichess analysis: feeding Lichess's own
 * per-move evals into Cherry's maths must reproduce the accuracy and the
 * inaccuracy/mistake/blunder judgments Lichess reported for the game.
 * Fixtures are public games: see the `source` field.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { gameAccuracy } from '../src/core/accuracy/accuracy'
import { parseGame } from '../src/core/chess/pgn'
import { lichessJudgment } from '../src/core/classify/judgment'
import { cappedCp, cp } from '../src/core/eval/score'
import type { LichessGame } from '../src/sources/lichess'
import { lichessScores, lichessScoresOrNull } from '../validation/lichessData'

interface Fixture {
  id: string
  pgn: string
  analysis: { eval?: number; mate?: number; judgment?: string }[]
  lichess: {
    accuracy: { w: number; b: number }
    counts: Record<'w' | 'b', { inaccuracy: number; mistake: number; blunder: number }>
  }
}

const fixtures = JSON.parse(readFileSync(new URL('./fixtures/lichess-analysed.json', import.meta.url), 'utf8')) as Fixture[]

function asLichessGame(f: Fixture): LichessGame {
  return {
    id: f.id,
    rated: true,
    variant: 'standard',
    speed: 'blitz',
    status: 'mate',
    players: { white: {}, black: {} },
    analysis: f.analysis.map((a) => ({
      eval: a.eval,
      mate: a.mate,
      judgment: a.judgment ? { name: a.judgment as 'Inaccuracy', comment: '' } : undefined,
    })),
  }
}

describe.each(fixtures)('Lichess game $id', (f) => {
  const game = parseGame(f.pgn)
  const lg = asLichessGame(f)

  it('reproduces Lichess’s accuracy from Lichess’s evals', () => {
    const scores = lichessScoresOrNull(lg, game).map((s) => (s ? cappedCp(s) : null))
    // Lichess's export omits the initial eval; 20cp matches its stored engine eval here.
    const acc = gameAccuracy([20, ...scores], 'w')
    expect(Math.round(acc.white!)).toBe(f.lichess.accuracy.w)
    expect(Math.round(acc.black!)).toBe(f.lichess.accuracy.b)
  })

  it('reproduces every Lichess judgment, move by move', () => {
    const scores = lichessScores(lg, game)
    const ours = game.moves.map((m, i) => lichessJudgment(i === 0 ? cp(20) : scores[i - 1], scores[i], m.color, false))
    const theirs = f.analysis.slice(0, game.moves.length).map((a) => a.judgment?.toLowerCase() ?? null)
    while (theirs.length < ours.length) theirs.push(null)
    expect(ours).toEqual(theirs)

    const counts = { w: { inaccuracy: 0, mistake: 0, blunder: 0 }, b: { inaccuracy: 0, mistake: 0, blunder: 0 } }
    game.moves.forEach((m, i) => ours[i] && counts[m.color][ours[i]!]++)
    expect(counts).toEqual(f.lichess.counts)
  })
})
