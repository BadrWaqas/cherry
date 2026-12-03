import { describe, expect, it } from 'vitest'
import { chessComResult, fetchChessComGames, fromChessComGame, type ChessComGame } from '../src/sources/chesscom'
import { fetchLichessGames, fromLichessGame, type LichessGame } from '../src/sources/lichess'
import { summariesFromPgn } from '../src/sources/pgnInput'
import { SourceError } from '../src/sources/types'

const ccGame = (over: Partial<ChessComGame>): ChessComGame => ({
  url: 'https://www.chess.com/game/live/1',
  pgn: '[Event "Live Chess"]\n\n1. e4 e5 *',
  end_time: 1_700_000_000,
  time_class: 'blitz',
  rules: 'chess',
  white: { username: 'A', rating: 1200, result: 'win' },
  black: { username: 'B', rating: 1250, result: 'resigned' },
  ...over,
})

function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    const key = Object.keys(routes).find((k) => url.startsWith(k))
    if (!key) return new Response('not found', { status: 404 })
    const body = routes[key]
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 })
  }) as typeof fetch
}

describe('Chess.com source', () => {
  it('maps results, including draws and timeouts', () => {
    expect(chessComResult(ccGame({}))).toBe('1-0')
    expect(
      chessComResult(ccGame({ white: { username: 'A', result: 'timeout' }, black: { username: 'B', result: 'win' } })),
    ).toBe('0-1')
    expect(
      chessComResult(ccGame({ white: { username: 'A', result: 'stalemate' }, black: { username: 'B', result: 'stalemate' } })),
    ).toBe('1/2-1/2')
  })

  it('marks variants as unsupported and keeps site accuracy', () => {
    expect(fromChessComGame(ccGame({ rules: 'chess960' })).supported).toBe(false)
    expect(fromChessComGame(ccGame({ accuracies: { white: 81.2, black: 70.4 } })).siteAccuracy).toEqual({
      white: 81.2,
      black: 70.4,
    })
  })

  it('reads the newest archives first and returns newest games first', async () => {
    const base = 'https://api.chess.com/pub/player/someone/games'
    const fetchFn = fakeFetch({
      [`${base}/archives`]: { archives: [`${base}/2026/10`, `${base}/2026/11`] },
      [`${base}/2026/11`]: { games: [ccGame({ url: 'nov-1' }), ccGame({ url: 'nov-2' })] },
      [`${base}/2026/10`]: { games: [ccGame({ url: 'oct-1' }), ccGame({ url: 'oct-2' })] },
    })
    const games = await fetchChessComGames('Someone', 3, { fetchFn })
    expect(games.map((g) => g.url)).toEqual(['nov-2', 'nov-1', 'oct-2'])
  })

  it('keeps reading back until enough games pass the filter', async () => {
    const base = 'https://api.chess.com/pub/player/someone/games'
    const fetchFn = fakeFetch({
      [`${base}/archives`]: { archives: [`${base}/2026/09`, `${base}/2026/10`, `${base}/2026/11`] },
      [`${base}/2026/11`]: { games: [ccGame({ url: 'nov-1', time_class: 'rapid' }), ccGame({ url: 'nov-2' })] },
      [`${base}/2026/10`]: { games: [ccGame({ url: 'oct-1', time_class: 'rapid' })] },
      [`${base}/2026/09`]: { games: [ccGame({ url: 'sep-1', time_class: 'rapid' })] },
    })
    const rapid = (g: { speed: string | null }) => g.speed === 'rapid'
    const games = await fetchChessComGames('Someone', 2, { fetchFn }, { filter: rapid })
    expect(games.map((g) => g.url)).toEqual(['nov-1', 'oct-1'])
    const limited = await fetchChessComGames('Someone', 5, { fetchFn }, { filter: rapid, maxMonths: 1 })
    expect(limited.map((g) => g.url)).toEqual(['nov-1'])
  })

  it('reports unknown users and bad usernames clearly', async () => {
    await expect(fetchChessComGames('nobody', 5, { fetchFn: fakeFetch({}) })).rejects.toThrow(/not found/)
    await expect(fetchChessComGames('bad name!', 5)).rejects.toBeInstanceOf(SourceError)
  })
})

describe('Lichess source', () => {
  const game: LichessGame = {
    id: 'abcd1234',
    rated: true,
    variant: 'standard',
    speed: 'rapid',
    status: 'mate',
    winner: 'black',
    lastMoveAt: 1_700_000_000_000,
    players: {
      white: { user: { name: 'W', id: 'w' }, rating: 1500, analysis: { inaccuracy: 1, mistake: 0, blunder: 2, acpl: 60, accuracy: 70 } },
      black: { aiLevel: 3, analysis: { inaccuracy: 0, mistake: 0, blunder: 0, acpl: 10, accuracy: 95 } },
    },
    pgn: '1. f3 e5 2. g4 Qh4# 0-1',
  }

  it('normalises players, results and accuracy', () => {
    const s = fromLichessGame(game)
    expect(s.result).toBe('0-1')
    expect(s.black.name).toBe('Stockfish level 3')
    expect(s.siteAccuracy).toEqual({ white: 70, black: 95 })
    expect(s.url).toBe('https://lichess.org/abcd1234')
    expect(fromLichessGame({ ...game, variant: 'crazyhouse' }).supported).toBe(false)
  })

  it('parses ndjson responses', async () => {
    const ndjson = [game, { ...game, id: 'efgh5678' }].map((g) => JSON.stringify(g)).join('\n') + '\n'
    const games = await fetchLichessGames('Wplayer', 2, { fetchFn: fakeFetch({ 'https://lichess.org/api/games/user/Wplayer': ndjson }) })
    expect(games.map((g) => g.id)).toEqual(['abcd1234', 'efgh5678'])
  })

  it('asks for clocks, colour and time controls only when told to', async () => {
    const urls: string[] = []
    const fetchFn = (async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return new Response(`${JSON.stringify(game)}\n`, { status: 200 })
    }) as typeof fetch
    await fetchLichessGames('Wplayer', 5, { fetchFn })
    await fetchLichessGames('Wplayer', 50, { fetchFn }, { clocks: true, color: 'black', perfType: 'blitz' })
    const [plain, stats] = urls.map((u) => new URL(u).searchParams)
    expect([plain.get('clocks'), plain.get('color'), plain.get('perfType'), plain.get('max')]).toEqual(['false', null, null, '5'])
    expect([stats.get('clocks'), stats.get('color'), stats.get('perfType'), stats.get('max')]).toEqual(['true', 'black', 'blitz', '50'])
  })
})

describe('pasted PGN', () => {
  it('lists every game in a multi-game paste', () => {
    const list = summariesFromPgn('[White "A"]\n[WhiteElo "1500"]\n\n1. e4 *\n\n[White "C"]\n\n1. d4 *')
    expect(list.map((g) => [g.white.name, g.white.rating])).toEqual([
      ['A', 1500],
      ['C', null],
    ])
  })
  it('marks unreadable games as unsupported instead of failing the whole paste', () => {
    const list = summariesFromPgn('[White "A"]\n\n1. e4 e5 2. Ke3 *\n\n[White "B"]\n\n1. d4 *')
    expect(list.map((g) => g.supported)).toEqual([false, true])
  })
})
