export type GameSource = 'chesscom' | 'lichess' | 'pgn'

export interface PlayerSummary {
  name: string
  rating: number | null
}

/** A game listed from an online account (or pasted), before analysis. */
export interface GameSummary {
  id: string
  source: GameSource
  url: string | null
  white: PlayerSummary
  black: PlayerSummary
  /** "1-0", "0-1", "1/2-1/2" or "*". */
  result: string
  /** e.g. "blitz", "rapid". */
  speed: string | null
  endTime: Date | null
  pgn: string
  /** Only standard chess (incl. custom start positions) can be reviewed. */
  supported: boolean
  /** Accuracy the site itself reported, when available (for comparison). */
  siteAccuracy: { white: number; black: number } | null
}

export class SourceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SourceError'
  }
}

export interface FetchOptions {
  signal?: AbortSignal
  /** Node needs an explicit User-Agent for some APIs; browsers send their own. */
  userAgent?: string
  fetchFn?: typeof fetch
}
