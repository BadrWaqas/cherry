import { Chess, DEFAULT_POSITION } from 'chess.js'
import type { Color, GameMove, GamePosition, ParsedGame, PieceSymbol, Terminal } from '../types'

export class PgnError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PgnError'
  }
}

const SUPPORTED_VARIANTS = new Set(['', 'standard', 'from position', 'fromposition'])

/**
 * Splits a PGN file that may contain several games into one string per game.
 * A new game starts at a tag line ("[Event ...]") that follows movetext.
 * Brace comments are tracked so a "[" inside "{...}" never splits a game.
 */
export function splitPgn(text: string): string[] {
  const lines = normalize(text).split('\n')
  const games: string[] = []
  let current: string[] = []
  let seenMoves = false
  let braceDepth = 0

  for (const line of lines) {
    const trimmed = line.trim()
    const isTag = braceDepth === 0 && /^\[\w+\s+".*"\]$/.test(trimmed)
    if (isTag && seenMoves) {
      games.push(current.join('\n'))
      current = []
      seenMoves = false
    }
    current.push(line)
    if (!isTag && trimmed !== '' && braceDepth === 0 && !trimmed.startsWith(';')) seenMoves = true
    for (const ch of line) {
      if (ch === '{') braceDepth++
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1)
    }
  }
  if (current.some((l) => l.trim() !== '')) games.push(current.join('\n'))
  return games.map((g) => g.trim()).filter((g) => g.length > 0)
}

/**
 * Parses a single-game PGN into a list of moves and positions.
 * Comments, NAGs and variations are accepted and ignored (only the main line
 * is reviewed). Custom start positions via [SetUp "1"] [FEN "..."] work.
 */
export function parseGame(pgn: string): ParsedGame {
  const text = normalize(pgn).trim()
  if (!text) throw new PgnError('The PGN is empty.')

  const loader = new Chess()
  try {
    loader.loadPgn(text)
  } catch (err) {
    throw new PgnError(`Could not read this PGN: ${(err as Error).message}`)
  }

  const headers = cleanHeaders(loader.getHeaders())
  const variant = (headers.Variant ?? '').toLowerCase()
  if (!SUPPORTED_VARIANTS.has(variant)) {
    throw new PgnError(`The "${headers.Variant}" variant isn't supported yet. Only standard chess can be reviewed.`)
  }

  const startFen = headers.FEN ?? DEFAULT_POSITION
  assertPlayablePosition(startFen)
  const verbose = loader.history({ verbose: true })
  if (verbose.length === 0) throw new PgnError('This PGN has no moves to review.')

  // Replay on a fresh board so repetition/50-move state is tracked from the
  // true start position (chess.js keeps that history internally).
  const board = new Chess(startFen)
  const positions: GamePosition[] = [describePosition(board, 0)]
  const moves: GameMove[] = []

  verbose.forEach((m, i) => {
    const fenBefore = board.fen()
    const moveNumber = Number(fenBefore.split(' ')[5])
    const played = board.move({ from: m.from, to: m.to, promotion: m.promotion })
    moves.push({
      ply: i + 1,
      moveNumber,
      color: played.color as Color,
      san: played.san,
      uci: played.lan,
      from: played.from,
      to: played.to,
      piece: played.piece as PieceSymbol,
      captured: played.captured as PieceSymbol | undefined,
      promotion: played.promotion as PieceSymbol | undefined,
      isCastle: played.isKingsideCastle() || played.isQueensideCastle(),
      isEnPassant: played.isEnPassant(),
      fenBefore,
      fenAfter: board.fen(),
    })
    positions.push(describePosition(board, i + 1))
  })

  return {
    headers,
    startFen,
    customStart: startFen !== DEFAULT_POSITION,
    moves,
    positions,
    result: headers.Result ?? '*',
    white: headers.White ?? 'White',
    black: headers.Black ?? 'Black',
  }
}

/**
 * chess.js accepts some impossible positions that crash Stockfish (e.g. the
 * side that just moved is still in check). Reject those up front.
 */
export function assertPlayablePosition(fen: string): void {
  const [placement, turn] = fen.split(' ')
  const count = (ch: string) => placement.split('').filter((c) => c === ch).length
  if (count('K') !== 1 || count('k') !== 1) {
    throw new PgnError('The starting position must have exactly one king per side.')
  }
  const ranks = placement.split('/')
  if (/[pP]/.test(ranks[0] ?? '') || /[pP]/.test(ranks[7] ?? '')) {
    throw new PgnError('The starting position has a pawn on the first or last rank.')
  }
  const flipped = fen.split(' ')
  flipped[1] = turn === 'w' ? 'b' : 'w'
  flipped[3] = '-'
  let opponentInCheck = false
  try {
    opponentInCheck = new Chess(flipped.join(' '), { skipValidation: true }).inCheck()
  } catch {
    /* ignore: chess.js already validated the real FEN */
  }
  if (opponentInCheck) {
    throw new PgnError('The starting position is impossible: the side not to move is in check.')
  }
}

function describePosition(board: Chess, index: number): GamePosition {
  return {
    index,
    fen: board.fen(),
    sideToMove: board.turn() as Color,
    inCheck: board.inCheck(),
    terminal: terminalOf(board),
  }
}

export function terminalOf(board: Chess): Terminal | null {
  if (board.isCheckmate()) return { kind: 'checkmate', winner: board.turn() === 'w' ? 'b' : 'w' }
  if (board.isStalemate()) return { kind: 'draw', reason: 'stalemate' }
  if (board.isInsufficientMaterial()) return { kind: 'draw', reason: 'insufficient-material' }
  if (board.isThreefoldRepetition()) return { kind: 'draw', reason: 'threefold-repetition' }
  if (board.isDrawByFiftyMoves()) return { kind: 'draw', reason: 'fifty-move-rule' }
  return null
}

/** chess.js fills missing Seven Tag Roster entries with "?"; drop those. */
function cleanHeaders(raw: Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v == null) continue
    const value = String(v).trim()
    if (value === '' || /^[?.]+$/.test(value) || value === '????.??.??') continue
    out[k] = value
  }
  return out
}

function normalize(text: string): string {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
}
