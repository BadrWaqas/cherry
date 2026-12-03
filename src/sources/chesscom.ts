/**
 * Chess.com Published-Data API (free, no key): https://www.chess.com/news/view/published-data-api
 * Lists the player's monthly archives and reads the most recent ones.
 */
import { SourceError, type FetchOptions, type GameSummary } from './types'

const API = 'https://api.chess.com/pub/player'

interface ChessComPlayer {
  username: string
  rating?: number
  result: string
}

export interface ChessComGame {
  url: string
  pgn?: string
  end_time?: number
  time_class?: string
  rules: string
  uuid?: string
  white: ChessComPlayer
  black: ChessComPlayer
  accuracies?: { white: number; black: number }
}

const DRAW_RESULTS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'])

export function chessComResult(g: ChessComGame): string {
  if (g.white.result === 'win') return '1-0'
  if (g.black.result === 'win') return '0-1'
  if (DRAW_RESULTS.has(g.white.result)) return '1/2-1/2'
  return '*'
}

export function fromChessComGame(g: ChessComGame): GameSummary {
  return {
    id: g.uuid ?? g.url,
    source: 'chesscom',
    url: g.url,
    white: { name: g.white.username, rating: g.white.rating ?? null },
    black: { name: g.black.username, rating: g.black.rating ?? null },
    result: chessComResult(g),
    speed: g.time_class ?? null,
    endTime: g.end_time ? new Date(g.end_time * 1000) : null,
    pgn: g.pgn ?? '',
    supported: g.rules === 'chess' && !!g.pgn,
    siteAccuracy: g.accuracies ?? null,
  }
}

export interface ChessComQuery {
  /** Only keep games this returns true for (e.g. one time control or colour). */
  filter?: (game: GameSummary) => boolean
  /** How many monthly archives to read back at most (default 6). */
  maxMonths?: number
}

/** Fetches the player's most recent games (newest first), reading back month by month. */
export async function fetchChessComGames(username: string, count = 20, opts: FetchOptions = {}, query: ChessComQuery = {}): Promise<GameSummary[]> {
  const user = username.trim().toLowerCase()
  if (!/^[a-z0-9_-]{2,40}$/.test(user)) throw new SourceError('That doesn’t look like a Chess.com username.')
  const get = (url: string) => getJson(url, opts)

  const archives = (await get(`${API}/${encodeURIComponent(user)}/games/archives`)) as { archives?: string[] }
  const months = [...(archives.archives ?? [])].reverse()
  if (months.length === 0) throw new SourceError(`No games found for “${username}” on Chess.com.`)

  const games: GameSummary[] = []
  for (const month of months.slice(0, query.maxMonths ?? 6)) {
    const data = (await get(month)) as { games?: ChessComGame[] }
    const list = (data.games ?? []).map(fromChessComGame).reverse().filter((g) => query.filter?.(g) ?? true)
    games.push(...list)
    if (games.length >= count) break
  }
  return games.slice(0, count)
}

async function getJson(url: string, opts: FetchOptions): Promise<unknown> {
  const f = opts.fetchFn ?? fetch
  let res: Response
  try {
    res = await f(url, {
      signal: opts.signal,
      headers: opts.userAgent ? { 'User-Agent': opts.userAgent } : undefined,
    })
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err
    throw new SourceError('Couldn’t reach Chess.com. Check your connection and try again.')
  }
  if (res.status === 404) throw new SourceError('Chess.com user not found.')
  if (res.status === 429) throw new SourceError('Chess.com is rate-limiting requests. Wait a minute and try again.')
  if (!res.ok) throw new SourceError(`Chess.com returned an error (${res.status}).`)
  return res.json()
}
