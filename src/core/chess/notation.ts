import { Chess } from 'chess.js'

export interface UciParts {
  from: string
  to: string
  promotion?: string
}

export function parseUci(uci: string): UciParts {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) throw new Error(`Not a UCI move: ${uci}`)
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }
}

/** Converts a UCI move to SAN in the given position, or null if illegal. */
export function uciToSan(fen: string, uci: string): string | null {
  try {
    const board = new Chess(fen)
    return board.move(parseUci(uci)).san
  } catch {
    return null
  }
}

/** Converts an engine principal variation to SAN, stopping at the first illegal move. */
export function pvToSan(fen: string, pv: readonly string[], maxMoves = pv.length): string[] {
  const board = new Chess(fen)
  const out: string[] = []
  for (const uci of pv.slice(0, maxMoves)) {
    try {
      out.push(board.move(parseUci(uci)).san)
    } catch {
      break
    }
  }
  return out
}

/** FEN without the halfmove/fullmove counters, used as a position key (EPD). */
export function fenToEpd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ')
}
