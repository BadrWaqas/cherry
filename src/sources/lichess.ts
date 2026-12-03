/**
 * Lichess API (free, no key needed for public games): https://lichess.org/api
 */
import { SourceError, type FetchOptions, type GameSummary } from './types'

const API = 'https://lichess.org/api'

export interface LichessPlayer {
  user?: { name: string; id: string }
  aiLevel?: number
  rating?: number
  analysis?: { inaccuracy: number; mistake: number; blunder: number; acpl: number; accuracy?: number }
}

export interface LichessAnalysisEntry {
  eval?: number
  mate?: number
  best?: string
  variation?: string
  judgment?: { name: 'Inaccuracy' | 'Mistake' | 'Blunder'; comment: string }
}

export interface LichessGame {
  id: string
  rated: boolean
  variant: string
  speed: string
  status: string
  lastMoveAt?: number
  createdAt?: number
  initialFen?: string
  winner?: 'white' | 'black'
  players: { white: LichessPlayer; black: LichessPlayer }
  pgn?: string
  analysis?: LichessAnalysisEntry[]
}

const SUPPORTED_VARIANTS = new Set(['standard', 'fromPosition'])

export function lichessResult(g: LichessGame): string {
  if (g.winner === 'white') return '1-0'
  if (g.winner === 'black') return '0-1'
  if (['draw', 'stalemate'].includes(g.status)) return '1/2-1/2'
  if (['started', 'created'].includes(g.status)) return '*'
  return '1/2-1/2'
}

function playerName(p: LichessPlayer): string {
  if (p.user) return p.user.name
  if (p.aiLevel) return `Stockfish level ${p.aiLevel}`
  return 'Anonymous'
}

export function fromLichessGame(g: LichessGame): GameSummary {
  const wa = g.players.white.analysis?.accuracy
  const ba = g.players.black.analysis?.accuracy
  return {
    id: g.id,
    source: 'lichess',
    url: `https://lichess.org/${g.id}`,
    white: { name: playerName(g.players.white), rating: g.players.white.rating ?? null },
    black: { name: playerName(g.players.black), rating: g.players.black.rating ?? null },
    result: lichessResult(g),
    speed: g.speed ?? null,
    endTime: g.lastMoveAt ? new Date(g.lastMoveAt) : null,
    pgn: g.pgn ?? '',
    supported: SUPPORTED_VARIANTS.has(g.variant) && !!g.pgn,
    siteAccuracy: wa != null && ba != null ? { white: wa, black: ba } : null,
  }
}

export interface LichessQuery {
  max?: number
  /** Only games Lichess has analysed (needed for validation). */
  analysed?: boolean
  /** Include per-move evals/judgments and accuracy. */
  withAnalysis?: boolean
  perfType?: string
  /** Only games played with this colour. */
  color?: 'white' | 'black'
  /** Include [%clk] clock comments in the PGN. */
  clocks?: boolean
}

/** Fetches raw Lichess games for a user (newest first). */
export async function fetchLichessRaw(username: string, query: LichessQuery = {}, opts: FetchOptions = {}): Promise<LichessGame[]> {
  const user = username.trim()
  if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) throw new SourceError('That doesn’t look like a Lichess username.')
  const params = new URLSearchParams({
    max: String(query.max ?? 20),
    pgnInJson: 'true',
    clocks: query.clocks ? 'true' : 'false',
    opening: 'true',
  })
  if (query.analysed) params.set('analysed', 'true')
  if (query.withAnalysis) {
    params.set('evals', 'true')
    params.set('accuracy', 'true')
  } else {
    params.set('evals', 'false')
  }
  if (query.perfType) params.set('perfType', query.perfType)
  if (query.color) params.set('color', query.color)

  const f = opts.fetchFn ?? fetch
  let res: Response
  try {
    res = await f(`${API}/games/user/${encodeURIComponent(user)}?${params}`, {
      signal: opts.signal,
      headers: {
        Accept: 'application/x-ndjson',
        ...(opts.userAgent ? { 'User-Agent': opts.userAgent } : {}),
      },
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new SourceError('Couldn’t reach Lichess. Check your connection and try again.')
  }
  if (res.status === 404) throw new SourceError('Lichess user not found.')
  if (res.status === 429) throw new SourceError('Lichess is rate-limiting requests. Wait a minute and try again.')
  if (!res.ok) throw new SourceError(`Lichess returned an error (${res.status}).`)
  const text = await res.text()
  return text
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as LichessGame)
}

export async function fetchLichessGames(
  username: string,
  count = 20,
  opts: FetchOptions = {},
  query: Omit<LichessQuery, 'max'> = {},
): Promise<GameSummary[]> {
  const games = await fetchLichessRaw(username, { ...query, max: count }, opts)
  if (games.length === 0) throw new SourceError(`No games found for “${username}” on Lichess.`)
  return games.map(fromLichessGame)
}
