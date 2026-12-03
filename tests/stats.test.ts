/**
 * My stats: clock parsing, phases, mistake patterns and the aggregations.
 */
import { describe, expect, it } from 'vitest'
import { parseGame } from '../src/core/chess/pgn'
import { cp, mate, type Score } from '../src/core/eval/score'
import { buildReview, type PositionEvalInput } from '../src/core/review/buildReview'
import {
  computeStats,
  minOpeningGames,
  normalizeTimeClass,
  openingFamily,
  outcomeFor,
  toStatsGame,
  type StatsGame,
  type StatsMove,
} from '../src/core/stats/aggregate'
import { clockBeforeMove, lowTimeFlags, lowTimeThreshold, parseClock, parseClocks, parseTimeControl } from '../src/core/stats/clock'
import { captureGain, mistakeTypes } from '../src/core/stats/mistakeTypes'
import { gamePhases, piecesOnBoard } from '../src/core/stats/phase'

describe('clocks', () => {
  it('reads time controls, and gives none for daily or untimed games', () => {
    expect(parseTimeControl('600')).toEqual({ base: 600, increment: 0 })
    expect(parseTimeControl('180+2')).toEqual({ base: 180, increment: 2 })
    expect(parseTimeControl('1/86400')).toBeNull()
    expect(parseTimeControl('-')).toBeNull()
    expect(parseTimeControl(undefined)).toBeNull()
  })

  it('reads clock readings', () => {
    expect(parseClock('0:09:59.9')).toBeCloseTo(599.9)
    expect(parseClock('0:00:05')).toBe(5)
    expect(parseClock('71:59:58')).toBe(71 * 3600 + 59 * 60 + 58)
    expect(parseClock('soon')).toBeNull()
  })

  it('reads Chess.com movetext', () => {
    const pgn = `[Event "Live Chess"]\n[TimeControl "600"]\n\n1. e3 {[%clk 0:09:59.9]} 1... e5 {[%clk 0:09:56.9]} 2. d4 {[%clk 0:09:59.8]} 2... exd4 {[%clk 0:09:55.5]} 0-1`
    expect(parseClocks(pgn)).toEqual([599.9, 596.9, 599.8, 595.5])
  })

  it('reads Lichess movetext and skips variations, NAGs and other comments', () => {
    const pgn = `[Event "Rated blitz game"]\n[TimeControl "180+0"]\n\n1. e4 { [%eval 0.2] [%clk 0:03:00] } 1... c5 $1 { [%clk 0:03:00] } 2. Nf3 (2. c3 { [%clk 0:01:00] } d5) 2... d6 { [%clk 0:02:58] } 3. d4 { no clock here } 1-0`
    expect(parseClocks(pgn)).toEqual([180, 180, null, 178, null])
  })

  it('gives null when the movetext has something it can’t read', () => {
    expect(parseClocks('1. e4 {[%clk 0:01:00]} banana 1-0')).toBeNull()
  })

  it('uses the mover’s own previous reading, or the starting time', () => {
    const tc = { base: 600, increment: 0 }
    const clocks = [590, 580, 500, 400, 50, 30]
    expect(clockBeforeMove(clocks, 1, tc)).toBe(600)
    expect(clockBeforeMove(clocks, 2, tc)).toBe(600)
    expect(clockBeforeMove(clocks, 3, tc)).toBe(590)
    expect(clockBeforeMove(clocks, 6, tc)).toBe(400)
  })

  it('flags moves begun with under 10% of the starting time', () => {
    expect(lowTimeThreshold({ base: 600, increment: 0 })).toBe(60)
    expect(lowTimeThreshold({ base: 180, increment: 2 })).toBe(18)
    const pgn = `[TimeControl "600"]\n\n1. e4 {[%clk 0:05:00]} e5 {[%clk 0:00:59]} 2. Nf3 {[%clk 0:00:30]} Nc6 {[%clk 0:00:20]} 3. Bc4 {[%clk 0:00:10]} *`
    // Ply 3 starts from White's 5:00, ply 4 from Black's 0:59, ply 5 from White's 0:30.
    expect(lowTimeFlags(pgn, '600', 5)).toEqual([false, false, false, true, true])
  })

  it('knows nothing about daily games, missing clocks or a move-count mismatch', () => {
    const pgn = `1. e4 {[%clk 23:00:00]} e5 {[%clk 22:00:00]} *`
    expect(lowTimeFlags(pgn, '1/86400', 2)).toEqual([null, null])
    expect(lowTimeFlags('1. e4 e5 *', '600', 2)).toEqual([null, null])
    expect(lowTimeFlags(pgn, '600', 3)).toEqual([null, null, null])
  })
})

describe('phases', () => {
  it('counts queens, rooks, bishops and knights', () => {
    expect(piecesOnBoard('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(14)
    expect(piecesOnBoard('8/5k2/8/3r4/8/2N5/5K2/8 w - - 0 50')).toBe(2)
  })

  it('opening for moves 1–10, endgame from 6 pieces or fewer (and it stays), middlegame between', () => {
    const full = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
    const six = 'r1bqk3/8/8/8/8/8/8/R1B1K1N1 w - - 0 1' // 3 + 3 pieces
    const seven = 'r1bqk3/8/8/8/8/8/8/R1BQK1N1 w - - 0 1'
    const moves = [
      { moveNumber: 1, fenBefore: full },
      { moveNumber: 10, fenBefore: full },
      { moveNumber: 11, fenBefore: full },
      { moveNumber: 30, fenBefore: seven },
      { moveNumber: 31, fenBefore: six },
      { moveNumber: 50, fenBefore: seven }, // a promotion added a piece back
    ]
    expect(gamePhases(moves)).toEqual(['opening', 'opening', 'middlegame', 'middlegame', 'endgame', 'endgame'])
    expect(gamePhases([{ moveNumber: 5, fenBefore: six }])).toEqual(['endgame'])
  })
})

/** A review built from hand-written evals: [score, best move] for each position. */
function reviewOf(pgn: string, evals: [Score, string | null][]) {
  const game = parseGame(pgn)
  const input: PositionEvalInput[] = evals.map(([score, best], index) => ({
    index,
    score,
    lines: best ? [{ score, pv: [best] }] : [],
    bestMove: best,
    depth: 12,
  }))
  return buildReview(game, input, null)
}

describe('mistake patterns', () => {
  // 2. Ba6?? leaves the bishop to be taken; 2... Nf6? doesn't take it.
  const review = reviewOf('1. e4 e5 2. Ba6 Nf6 3. Bb5', [
    [cp(30), 'e2e4'],
    [cp(30), 'e7e5'],
    [cp(30), 'g1f3'],
    [cp(-300), 'b7a6'],
    [cp(30), 'a6b5'],
    [cp(30), 'f6e4'],
  ])

  it('finds a piece left hanging when the engine’s reply takes it', () => {
    const ba6 = review.moves[2]
    expect(ba6.classification).toBe('blunder')
    expect(mistakeTypes(ba6, 'b7a6')).toEqual(['hanging-piece'])
    // Not when the engine's reply is something else.
    expect(mistakeTypes(ba6, 'g8f6')).toEqual([])
  })

  it('finds a missed winning capture', () => {
    const nf6 = review.moves[3]
    expect(['mistake', 'miss', 'blunder']).toContain(nf6.classification)
    expect(mistakeTypes(nf6, 'a6b5')).toEqual(['missed-capture'])
    expect(captureGain(nf6.move.fenBefore, 'b7a6')).toBe(3)
    // A pawn trade (exd5 Qxd5) wins nothing; a non-capture wins nothing.
    expect(captureGain('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4d5')).toBe(0)
    expect(captureGain('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'g1f3')).toBe(0)
  })

  it('only looks at Mistakes, Misses and Blunders', () => {
    expect(mistakeTypes(review.moves[0], 'e7e5')).toEqual([])
  })

  it('finds allowed and missed mates', () => {
    const r = reviewOf('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. d3', [
      [cp(30), 'e2e4'],
      [cp(30), 'e7e5'],
      [cp(30), 'g1f3'],
      [cp(30), 'g8f6'],
      [cp(30), 'g8f6'],
      [cp(30), 'g7g6'],
      [mate(1), 'h5f7'],
      [cp(-50), 'f6h5'],
    ])
    expect(mistakeTypes(r.moves[5], 'h5f7')).toEqual(['allowed-mate'])
    expect(['miss', 'blunder']).toContain(r.moves[6].classification)
    expect(mistakeTypes(r.moves[6], 'f6h5')).toContain('missed-mate')
  })
})

describe('toStatsGame', () => {
  const pgn = '[White "Me"]\n[Black "Them"]\n[Result "0-1"]\n[TimeControl "600"]\n\n1. e4 {[%clk 0:09:00]} e5 {[%clk 0:09:00]} 2. Ba6 {[%clk 0:00:50]} Nf6 {[%clk 0:08:00]} 3. Bb5 {[%clk 0:00:40]} 0-1'
  const review = reviewOf(pgn, [
    [cp(30), 'e2e4'],
    [cp(30), 'e7e5'],
    [cp(30), 'g1f3'],
    [cp(-300), 'b7a6'],
    [cp(30), 'a6b5'],
    [cp(30), 'f6e4'],
  ])

  it('keeps the player’s own moves with phase, clock and patterns', () => {
    const g = toStatsGame({ id: 'g1', result: '0-1', speed: 'rapid', endTime: new Date(1000), pgn }, review, 'me')!
    expect(g.color).toBe('w')
    expect(g.outcome).toBe('loss')
    expect(g.opponent).toBe('Them')
    expect(g.timeClass).toBe('rapid')
    expect(g.moves.map((m) => m.ply)).toEqual([1, 3, 5])
    expect(g.moves.map((m) => m.phase)).toEqual(['opening', 'opening', 'opening'])
    expect(g.moves.map((m) => m.lowTime)).toEqual([false, false, true])
    expect(g.moves[1]).toMatchObject({ label: '2. Ba6', classification: 'blunder', types: ['hanging-piece'] })
  })

  it('skips games the player isn’t in', () => {
    expect(toStatsGame({ id: 'g1', result: '0-1', speed: null, endTime: null, pgn }, review, 'someone')).toBeNull()
  })
})

describe('helpers', () => {
  it('names opening families and time classes, and reads results', () => {
    expect(openingFamily('Sicilian Defense: Najdorf Variation, English Attack')).toBe('Sicilian Defense')
    expect(openingFamily("Queen's Pawn Game")).toBe("Queen's Pawn Game")
    expect(normalizeTimeClass('ultraBullet')).toBe('bullet')
    expect(normalizeTimeClass('correspondence')).toBe('daily')
    expect(normalizeTimeClass(null)).toBeNull()
    expect(outcomeFor('1-0', 'w')).toBe('win')
    expect(outcomeFor('1-0', 'b')).toBe('loss')
    expect(outcomeFor('1/2-1/2', 'b')).toBe('draw')
    expect(outcomeFor('*', 'w')).toBeNull()
  })

  it('needs more games per opening for bigger samples', () => {
    expect(minOpeningGames(25)).toBe(3)
    expect(minOpeningGames(50)).toBe(3)
    expect(minOpeningGames(100)).toBe(5)
  })
})

let seq = 0
function move(over: Partial<StatsMove> = {}): StatsMove {
  return { ply: ++seq, label: `m${seq}`, classification: 'best', accuracy: 90, isBook: false, phase: 'middlegame', lowTime: false, types: [], ...over }
}
function game(over: Partial<StatsGame> = {}): StatsGame {
  return { id: `g${++seq}`, color: 'w', opponent: 'x', outcome: 'win', timeClass: 'blitz', endTime: seq, family: 'Italian Game', openingName: null, accuracy: 80, moves: [move()], ...over }
}

describe('computeStats', () => {
  it('adds up results, accuracy and blunders per game', () => {
    const s = computeStats([
      game({ outcome: 'win', accuracy: 90, moves: [move({ classification: 'blunder' }), move({ classification: 'blunder' })] }),
      game({ outcome: 'draw', accuracy: 70, moves: [move({ classification: 'mistake' })] }),
      game({ outcome: 'loss', accuracy: null, moves: [move({ classification: 'miss' })] }),
    ])
    expect(s.games).toBe(3)
    expect(s.record).toEqual({ win: 1, draw: 1, loss: 1 })
    expect(s.accuracy).toBe(80)
    expect(s.blundersPerGame).toBeCloseTo(2 / 3)
    expect(s.mistakesPerGame).toBeCloseTo(2 / 3)
    expect(s.errors).toBe(4)
    expect(s.evidence.blunders).toHaveLength(2)
  })

  it('splits openings by colour and ranks best and worst only with enough games', () => {
    const games = [
      ...[1, 2, 3].map(() => game({ family: 'Italian Game', outcome: 'win' })),
      ...[1, 2, 3].map(() => game({ family: 'French Defense', outcome: 'loss' })),
      game({ family: 'Bird Opening', outcome: 'loss' }), // too few games to rank
      game({ family: 'Sicilian Defense', color: 'b', outcome: 'win' }),
    ]
    const s = computeStats(games)
    expect(s.openings.w.rows.map((r) => r.family)).toEqual(['Italian Game', 'French Defense', 'Bird Opening'])
    expect(s.openings.w.best).toBe('Italian Game')
    expect(s.openings.w.worst).toBe('French Defense')
    expect(s.openings.w.rows[0]).toMatchObject({ games: 3, score: 100, record: { win: 3, draw: 0, loss: 0 } })
    expect(s.openings.b.rows).toHaveLength(1)
    expect(s.openings.b.best).toBeNull()
  })

  it('only calls an opening best or worst against the player’s overall score', () => {
    const games = [
      ...[1, 2, 3, 4].map((i) => game({ family: 'Caro-Kann Defense', outcome: i === 1 ? 'loss' : 'win' })), // 75%
      ...[1, 2, 3, 4].map(() => game({ family: 'Indian Defense', outcome: 'win' })), // 100%
    ]
    const s = computeStats(games)
    expect(s.openings.w.best).toBe('Indian Defense')
    expect(s.openings.w.worst).toBe('Caro-Kann Defense') // below the overall 87.5%
    const allWins = computeStats([1, 2, 3, 4, 5, 6].map((i) => game({ family: i <= 3 ? 'A' : 'B', outcome: 'win' })))
    expect(allWins.openings.w.best).toBeNull()
    expect(allWins.openings.w.worst).toBeNull()
  })

  it('counts errors per game that reached each phase', () => {
    const s = computeStats([
      game({ moves: [move({ phase: 'opening', classification: 'inaccuracy' }), move({ phase: 'endgame', classification: 'blunder' })] }),
      game({ moves: [move({ phase: 'opening', classification: 'mistake' }), move({ phase: 'middlegame', classification: 'miss' })] }),
    ])
    const [opening, middlegame, endgame] = s.phases
    expect(opening).toMatchObject({ games: 2, inaccuracies: 0.5, mistakes: 0.5, blunders: 0 })
    expect(middlegame).toMatchObject({ games: 1, mistakes: 1 })
    expect(endgame).toMatchObject({ games: 1, blunders: 1 })
    expect(endgame.evidence).toHaveLength(1)
  })

  it('orders the trend oldest first with a moving average', () => {
    const s = computeStats([game({ endTime: 3, accuracy: 90 }), game({ endTime: 1, accuracy: 70 }), game({ endTime: 2, accuracy: 80 })])
    expect(s.trend.map((p) => p.accuracy)).toEqual([70, 80, 90])
    expect(s.trend.map((p) => p.average)).toEqual([70, 75, 80])
    expect(s.trendWindow).toBe(5)
  })

  it('groups by time control', () => {
    const s = computeStats([game({ timeClass: 'rapid', accuracy: 60 }), game({ timeClass: 'bullet', accuracy: 50 }), game({ timeClass: 'rapid', accuracy: 80 })])
    expect(s.timeClasses.map((t) => [t.timeClass, t.games, t.accuracy])).toEqual([
      ['bullet', 1, 50],
      ['rapid', 2, 70],
    ])
  })

  it('compares error rates low on time and not, leaving out book moves and moves without clocks', () => {
    const lowMoves = Array.from({ length: 20 }, (_, i) => move({ lowTime: true, classification: i < 5 ? 'blunder' : 'good', accuracy: 50 }))
    const calmMoves = Array.from({ length: 40 }, (_, i) => move({ lowTime: false, classification: i < 2 ? 'mistake' : 'best' }))
    const s = computeStats([game({ moves: [...lowMoves, ...calmMoves, move({ isBook: true, lowTime: false }), move({ lowTime: null })] })])
    expect(s.pressure.low).toMatchObject({ moves: 20, errors: 5, errorRate: 25, accuracy: 50 })
    expect(s.pressure.normal).toMatchObject({ moves: 40, errors: 2, errorRate: 5 })
    expect(s.pressure.enough).toBe(true)
    expect(s.pressure.games).toBe(1)
    expect(computeStats([game({ moves: lowMoves.slice(0, 5) })]).pressure.enough).toBe(false)
  })

  it('counts mistake patterns and the errors that fit none', () => {
    const s = computeStats([
      game({ moves: [move({ classification: 'blunder', types: ['hanging-piece'] }), move({ classification: 'mistake' })] }),
      game({ moves: [move({ classification: 'blunder', types: ['hanging-piece', 'missed-capture'] })] }),
    ])
    const byType = Object.fromEntries(s.mistakeTypes.map((t) => [t.type, [t.count, t.games]]))
    expect(byType['hanging-piece']).toEqual([2, 2])
    expect(byType['missed-capture']).toEqual([1, 1])
    expect(byType['missed-mate']).toEqual([0, 0])
    expect(s.otherErrors).toHaveLength(1)
  })

  it('handles no games', () => {
    const s = computeStats([])
    expect(s.games).toBe(0)
    expect(s.accuracy).toBeNull()
    expect(s.blundersPerGame).toBe(0)
  })
})
