import { describe, expect, it } from 'vitest'
import { parseGame } from '../src/core/chess/pgn'
import type { MoveReview } from '../src/core/review/buildReview'
import { bestLine } from '../src/ui/bestLine'
import { soundForSan } from '../src/ui/sound'

describe('soundForSan', () => {
  it('picks the sound from the move, with check first', () => {
    expect(soundForSan('e4')).toBe('move')
    expect(soundForSan('Nxe5')).toBe('capture')
    expect(soundForSan('O-O')).toBe('castle')
    expect(soundForSan('O-O-O')).toBe('castle')
    expect(soundForSan('e8=Q')).toBe('promote')
    expect(soundForSan('exd8=N')).toBe('promote')
    expect(soundForSan('Qxf7#')).toBe('check')
    expect(soundForSan('O-O+')).toBe('check')
    expect(soundForSan('e8=Q+')).toBe('check')
  })
})

/** The review fields bestLine reads, for the last move of a game. */
function reviewOf(pgn: string, bestMoveSan: string | null, bestLineSan: string[]): MoveReview {
  const move = parseGame(pgn).moves.at(-1)!
  return { move, bestMoveSan, bestLineSan } as MoveReview
}

describe('bestLine', () => {
  it('replays the line from the position before the move, numbering each side', () => {
    const line = bestLine(reviewOf('1. e4 e5 2. Nf3 Nc6 3. Bc4 Nd4', 'Nf6', ['Nf6', 'Ng5', 'd5']))
    expect(line.map((m) => [m.label, m.san])).toEqual([
      ['3…', 'Nf6'],
      ['4.', 'Ng5'],
      ['', 'd5'],
    ])
    expect(line[0].uci).toBe('g8f6')
    expect(line[0].to).toBe('f6')
    expect(line[2].fen.startsWith('r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w')).toBe(true)
  })

  it('keeps promotions in the move it highlights', () => {
    const line = bestLine(reviewOf('[SetUp "1"]\n[FEN "8/4P1k1/8/8/8/8/8/4K3 w - - 0 1"]\n\n1. Kd2', 'e8=Q', ['e8=Q']))
    expect(line[0].uci).toBe('e7e8q')
  })

  it('falls back to just the best move when the line starts differently', () => {
    const line = bestLine(reviewOf('1. e4 e5 2. Nf3', 'Nc3', ['d4', 'exd4']))
    expect(line.map((m) => m.san)).toEqual(['Nc3'])
  })

  it('stops at an illegal move and is empty without a best move', () => {
    expect(bestLine(reviewOf('1. e4 e5 2. Nf3', 'Nc3', ['Nc3', 'Nf3', 'Nf6'])).map((m) => m.san)).toEqual(['Nc3'])
    expect(bestLine(reviewOf('1. e4', null, []))).toEqual([])
  })
})
