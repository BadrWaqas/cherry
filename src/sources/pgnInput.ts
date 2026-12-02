import { parseGame, splitPgn, PgnError } from '../core/chess/pgn'
import type { GameSummary } from './types'

/** Turns pasted PGN text (one or many games) into game summaries. */
export function summariesFromPgn(text: string): GameSummary[] {
  const games = splitPgn(text)
  if (games.length === 0) throw new PgnError('Paste a PGN to review.')
  return games.map((pgn, i) => {
    let headers: Record<string, string> = {}
    let supported = true
    try {
      headers = parseGame(pgn).headers
    } catch {
      supported = false
    }
    const rating = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null)
    return {
      id: `pgn-${i}`,
      source: 'pgn' as const,
      url: headers.Site?.startsWith('http') ? headers.Site : (headers.Link ?? null),
      white: { name: headers.White ?? 'White', rating: rating(headers.WhiteElo) },
      black: { name: headers.Black ?? 'Black', rating: rating(headers.BlackElo) },
      result: headers.Result ?? '*',
      speed: null,
      endTime: null,
      pgn,
      supported,
      siteAccuracy: null,
    }
  })
}
