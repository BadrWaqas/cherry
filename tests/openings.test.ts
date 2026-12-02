import { describe, expect, it } from 'vitest'
import { countBookMoves, identifyOpening, loadOpeningBook } from '../src/core/openings/book'
import { parseGame } from '../src/core/chess/pgn'

describe('opening book (Lichess chess-openings dataset)', async () => {
  const book = await loadOpeningBook()

  it('names the deepest opening reached and counts book moves', () => {
    const g = parseGame('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Qd7 *')
    const opening = identifyOpening(g, book)
    expect(opening?.eco).toMatch(/^C[89]\d$/)
    expect(opening?.name).toMatch(/^Ruy Lopez/)
    expect(countBookMoves(g, book)).toBeGreaterThanOrEqual(12)
    expect(countBookMoves(g, book)).toBeLessThan(g.moves.length)
  })

  it('recognises transpositions by position, not move order', () => {
    const a = parseGame('1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 *')
    const b = parseGame('1. c4 e6 2. Nc3 Nf6 3. d4 Bb4 *')
    expect(identifyOpening(a, book)?.name).toMatch(/Nimzo-Indian/)
    expect(identifyOpening(b, book)?.name).toBe(identifyOpening(a, book)?.name)
  })

  it('stops counting book moves at the first move outside the book', () => {
    const g = parseGame('1. e4 e5 2. Ke2 Ke7 3. Qe1 *') // Bongcloud is in the book; 2...Ke7 3. Qe1 isn't
    const n = countBookMoves(g, book)
    expect(n).toBeGreaterThanOrEqual(3)
    expect(n).toBeLessThan(5)
  })

  it('has no book moves or opening name for custom start positions', () => {
    const g = parseGame('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 *')
    expect(countBookMoves(g, book)).toBe(0)
    expect(identifyOpening(g, book)).toBeNull()
  })
})
