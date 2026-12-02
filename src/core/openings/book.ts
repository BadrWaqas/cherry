import { fenToEpd } from '../chess/notation'
import type { ParsedGame } from '../types'

export interface OpeningsData {
  names: [epd: string, eco: string, name: string][]
  book: string[]
}

export interface Opening {
  eco: string
  name: string
  /** Ply after which this named position was reached. */
  ply: number
}

export interface OpeningBook {
  isBook(fen: string): boolean
  nameOf(fen: string): { eco: string; name: string } | null
}

export function createOpeningBook(data: OpeningsData): OpeningBook {
  const book = new Set(data.book)
  const names = new Map(data.names.map(([epd, eco, name]) => [epd, { eco, name }]))
  return {
    isBook: (fen) => book.has(fenToEpd(fen)),
    nameOf: (fen) => names.get(fenToEpd(fen)) ?? null,
  }
}

/**
 * Number of leading moves that stay inside the opening book. Positions are
 * matched (not move sequences), so transpositions count. Games from a custom
 * start position have no book moves.
 */
export function countBookMoves(game: ParsedGame, book: OpeningBook): number {
  if (game.customStart) return 0
  let n = 0
  for (const m of game.moves) {
    if (!book.isBook(m.fenAfter)) break
    n++
  }
  return n
}

/** The deepest named opening position reached in the game (Lichess-style). */
export function identifyOpening(game: ParsedGame, book: OpeningBook, maxPly = 60): Opening | null {
  if (game.customStart) return null
  let found: Opening | null = null
  for (const m of game.moves.slice(0, maxPly)) {
    const hit = book.nameOf(m.fenAfter)
    if (hit) found = { ...hit, ply: m.ply }
  }
  return found
}

let cached: Promise<OpeningBook> | null = null

/** Lazily loads the bundled dataset (kept out of the main JS bundle). */
export function loadOpeningBook(): Promise<OpeningBook> {
  cached ??= import('../../data/openings.json').then((m) =>
    createOpeningBook((m.default ?? m) as unknown as OpeningsData),
  )
  return cached
}
