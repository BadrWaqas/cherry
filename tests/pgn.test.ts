import { describe, expect, it } from 'vitest'
import { PgnError, parseGame, splitPgn } from '../src/core/chess/pgn'
import { fenToEpd, pvToSan, uciToSan } from '../src/core/chess/notation'

describe('parseGame', () => {
  it('keeps only the main line, ignoring comments, NAGs and nested variations', () => {
    const g = parseGame(`[Event "Test"]
[White "Alice"]
[Black "Bob"]
[Result "1-0"]

1. e4 {best by test} e5 (1... c5 2. Nf3 (2. c3 d5) d6) 2. Nf3 $1 Nc6 3. Bb5!? a6 {[%clk 0:02:59.9]} 1-0`)
    expect(g.moves.map((m) => m.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'])
    expect(g.positions).toHaveLength(7)
    expect(g.white).toBe('Alice')
    expect(g.result).toBe('1-0')
    expect(g.customStart).toBe(false)
  })

  it('reads Chess.com style PGNs with clock comments and move-number repeats', () => {
    const g = parseGame(`[Site "Chess.com"]
[TimeControl "180"]

1. d4 {[%clk 0:02:59.9]} 1... d5 {[%clk 0:02:58.1]} 2. c4 {[%clk 0:02:57]} 2... e6 {[%clk 0:02:55.3]} *`)
    expect(g.moves.map((m) => m.uci)).toEqual(['d2d4', 'd7d5', 'c2c4', 'e7e6'])
  })

  it('supports games from a custom FEN with Black to move', () => {
    const g = parseGame(`[SetUp "1"]
[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1"]

1... Kd7 2. e4 Ke6 *`)
    expect(g.customStart).toBe(true)
    expect(g.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1')
    expect(g.moves[0]).toMatchObject({ ply: 1, color: 'b', moveNumber: 1, san: 'Kd7' })
    expect(g.moves[1]).toMatchObject({ ply: 2, color: 'w', moveNumber: 2, san: 'e4' })
    expect(g.positions[0].sideToMove).toBe('b')
  })

  it('flags en passant captures and records the correct UCI', () => {
    const g = parseGame('1. e4 Nf6 2. e5 d5 3. exd6 *')
    const ep = g.moves[4]
    expect(ep.isEnPassant).toBe(true)
    expect(ep.uci).toBe('e5d6')
    expect(ep.captured).toBe('p')
    // The en passant square appears in the FEN only when the capture is legal.
    expect(g.positions[4].fen.split(' ')[3]).toBe('d6')
  })

  it('handles castling on both sides with king-to-square UCI', () => {
    const g = parseGame('1. e4 d5 2. Nf3 Qd6 3. Bc4 Bd7 4. O-O Nc6 5. d3 O-O-O *')
    const castles = g.moves.filter((m) => m.isCastle)
    expect(castles.map((m) => [m.san, m.uci])).toEqual([
      ['O-O', 'e1g1'],
      ['O-O-O', 'e8c8'],
    ])
  })

  it('handles promotion and underpromotion', () => {
    const g = parseGame(`[SetUp "1"]
[FEN "8/4P3/8/8/8/8/k6p/4K3 w - - 0 1"]

1. e8=N Kb2 2. Nd6 h1=Q+ *`)
    expect(g.moves[0]).toMatchObject({ uci: 'e7e8n', promotion: 'n', san: 'e8=N' })
    expect(g.moves[3]).toMatchObject({ uci: 'h2h1q', promotion: 'q', san: 'h1=Q+' })
  })

  it('marks checkmate positions as terminal with the winner', () => {
    const g = parseGame('1. f3 e5 2. g4 Qh4# 0-1')
    const last = g.positions[g.positions.length - 1]
    expect(last.terminal).toEqual({ kind: 'checkmate', winner: 'b' })
    expect(last.inCheck).toBe(true)
    expect(g.positions.slice(0, -1).every((p) => p.terminal === null)).toBe(true)
  })

  it('marks stalemate as a terminal draw', () => {
    const g = parseGame(
      '1. e3 a5 2. Qh5 Ra6 3. Qxa5 h5 4. h4 Rah6 5. Qxc7 f6 6. Qxd7+ Kf7 7. Qxb7 Qd3 8. Qxb8 Qh7 9. Qxc8 Kg6 10. Qe6 1/2-1/2',
    )
    expect(g.positions.at(-1)!.terminal).toEqual({ kind: 'draw', reason: 'stalemate' })
  })

  it('detects threefold repetition from the start of the game', () => {
    const g = parseGame('1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2')
    expect(g.positions[4].terminal).toBeNull()
    expect(g.positions[8].terminal).toEqual({ kind: 'draw', reason: 'threefold-repetition' })
  })

  it('detects insufficient material', () => {
    const g = parseGame(`[SetUp "1"]
[FEN "8/8/8/4k3/8/8/3n4/4K3 w - - 0 1"]

1. Kxd2 *`)
    expect(g.positions[1].terminal).toEqual({ kind: 'draw', reason: 'insufficient-material' })
  })

  it('rejects illegal moves, empty input and unsupported variants', () => {
    expect(() => parseGame('1. e4 e5 2. Ke3 *')).toThrow(PgnError)
    expect(() => parseGame('   ')).toThrow(PgnError)
    expect(() => parseGame('[Event "x"]\n\n*')).toThrow(/no moves/)
    expect(() =>
      parseGame('[Variant "Chess960"]\n[SetUp "1"]\n[FEN "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"]\n\n9. g3 *'),
    ).toThrow(PgnError)
  })

  it('rejects impossible start positions that would crash the engine', () => {
    // Black is in check from the queen on f6 but it is White to move.
    expect(() => parseGame('[SetUp "1"]\n[FEN "7k/8/5QK1/8/8/8/8/8 w - - 0 1"]\n\n1. Kh6 *')).toThrow(
      /not to move is in check/,
    )
    expect(() => parseGame('[SetUp "1"]\n[FEN "P6k/8/8/8/8/8/8/K7 w - - 0 1"]\n\n1. Kb2 *')).toThrow(
      PgnError, // chess.js or our own check, either way a clear error
    )
  })

  it('accepts Lichess "From Position" games', () => {
    const g = parseGame('[Variant "From Position"]\n[FEN "4k3/8/8/8/8/8/8/R3K3 w Q - 0 1"]\n[SetUp "1"]\n\n1. O-O-O Kf7 *')
    expect(g.moves[0].uci).toBe('e1c1')
  })
})

describe('splitPgn', () => {
  it('splits multi-game files and ignores "[" inside brace comments', () => {
    const text = `[Event "a"]
[White "A"]

1. e4 {a comment
[with a bracket line]
} e5 1-0

[Event "b"]

1. d4 d5 0-1
`
    const games = splitPgn(text)
    expect(games).toHaveLength(2)
    expect(parseGame(games[0]).moves.map((m) => m.san)).toEqual(['e4', 'e5'])
    expect(parseGame(games[1]).headers.Event).toBe('b')
  })

  it('handles CRLF line endings and a BOM', () => {
    const games = splitPgn('﻿[Event "a"]\r\n\r\n1. e4 *\r\n\r\n[Event "b"]\r\n\r\n1. d4 *\r\n')
    expect(games).toHaveLength(2)
  })
})

describe('notation helpers', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  it('converts UCI and PVs to SAN', () => {
    expect(uciToSan(start, 'g1f3')).toBe('Nf3')
    expect(uciToSan(start, 'e2e5')).toBeNull()
    expect(pvToSan(start, ['e2e4', 'e7e5', 'g1f3', 'zzzz'])).toEqual(['e4', 'e5', 'Nf3'])
  })
  it('drops move counters for position keys', () => {
    expect(fenToEpd(start)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -')
  })
})
