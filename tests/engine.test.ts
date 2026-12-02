import { afterAll, describe, expect, it } from 'vitest'
import { LineCollector, parseBestMove, parseInfo } from '../src/engine/uci'
import { analyzeGame } from '../src/engine/analyzeGame'
import { parseGame } from '../src/core/chess/pgn'
import { checkmate, cp } from '../src/core/eval/score'
import { createNodeEngine } from '../validation/nodeEngine'
import { UciEngine } from '../src/engine/uciEngine'
import type { UciTransport } from '../src/engine/types'

/** Scripted stand-in for Stockfish that records every command it receives. */
class FakeTransport implements UciTransport {
  sent: string[] = []
  private listener: (line: string) => void = () => {}
  private readonly silent: boolean
  constructor(silent = false) {
    this.silent = silent
  }
  send(command: string): void {
    this.sent.push(command)
    if (this.silent) return
    const reply = (l: string) => queueMicrotask(() => this.listener(l))
    if (command === 'uci') reply('uciok')
    if (command === 'isready') reply('readyok')
    if (command.startsWith('go')) {
      reply('info depth 12 multipv 1 score cp 31 pv e2e4 e7e5')
      reply('info depth 12 multipv 2 score cp 20 pv d2d4')
      reply('bestmove e2e4 ponder e7e5')
    }
  }
  onLine(listener: (line: string) => void): void {
    this.listener = listener
  }
  terminate(): void {}
}

describe('UciEngine protocol', () => {
  it('sends position with move history, MultiPV and a node limit when asked', async () => {
    const t = new FakeTransport()
    const e = new UciEngine(t, { name: 'fake', hashMb: 16 })
    const r = await e.analyse({ startFen: 'startpos-fen', moves: ['e2e4', 'e7e5'], depth: 16, nodes: 1_000_000, multiPv: 2 })
    expect(t.sent).toContain('setoption name Hash value 16')
    expect(t.sent).toContain('setoption name MultiPV value 2')
    expect(t.sent).toContain('position fen startpos-fen moves e2e4 e7e5')
    expect(t.sent).toContain('go nodes 1000000')
    expect(r.bestMove).toBe('e2e4')
    expect(r.lines.map((l) => l.pv[0])).toEqual(['e2e4', 'd2d4'])
  })

  it('searches to a fixed depth by default', async () => {
    const t = new FakeTransport()
    await new UciEngine(t, { name: 'fake' }).analyse({ startFen: 'x', moves: [], depth: 14, multiPv: 1 })
    expect(t.sent).toContain('go depth 14')
    expect(t.sent).toContain('position fen x')
  })

  it('fails instead of hanging when the engine never starts', async () => {
    const e = new UciEngine(new FakeTransport(true), { name: 'dead', initTimeoutMs: 50 })
    await expect(e.init()).rejects.toThrow(/didn’t start/)
  })
})

describe('UCI parsing', () => {
  it('parses info lines with cp and mate scores', () => {
    expect(
      parseInfo('info depth 16 seldepth 22 multipv 2 score cp -35 nodes 1000 nps 5000 hashfull 3 time 200 pv e7e5 g1f3 b8c6'),
    ).toEqual({ depth: 16, multipv: 2, score: { cp: -35 }, bound: 'exact', pv: ['e7e5', 'g1f3', 'b8c6'] })
    expect(parseInfo('info depth 5 score mate -2 pv h5f7')).toMatchObject({ score: { mate: -2 }, multipv: 1 })
  })

  it('marks aspiration-window bounds and ignores lines without a pv', () => {
    expect(parseInfo('info depth 12 multipv 1 score cp 50 lowerbound nodes 5 pv e2e4')?.bound).toBe('lower')
    expect(parseInfo('info depth 12 multipv 1 score cp 50 upperbound pv e2e4')?.bound).toBe('upper')
    expect(parseInfo('info depth 1 currmove e2e4 currmovenumber 1')).toBeNull()
    expect(parseInfo('info string NNUE evaluation using nn.nnue')).toBeNull()
  })

  it('parses bestmove, including "(none)" for positions with no legal moves', () => {
    expect(parseBestMove('bestmove e7e8q ponder a2a1')).toBe('e7e8q')
    expect(parseBestMove('bestmove (none)')).toBeNull()
    expect(parseBestMove('info depth 1')).toBeUndefined()
  })

  it('keeps the deepest exact line per multipv slot', () => {
    const c = new LineCollector()
    c.push(parseInfo('info depth 10 multipv 1 score cp 20 pv e2e4')!)
    c.push(parseInfo('info depth 10 multipv 2 score cp 10 pv d2d4')!)
    c.push(parseInfo('info depth 11 multipv 1 score cp 90 lowerbound pv e2e4')!)
    c.push(parseInfo('info depth 11 multipv 1 score cp 30 pv e2e4 e7e5')!)
    c.push(parseInfo('info depth 11 multipv 2 score cp 15 pv d2d4 d7d5')!)
    expect(c.result().map((l) => [l.multipv, l.depth, l.score])).toEqual([
      [1, 11, { cp: 30 }],
      [2, 11, { cp: 15 }],
    ])
  })
})

describe('analyzeGame with real Stockfish (Node)', () => {
  const engine = createNodeEngine()
  afterAll(() => engine.dispose())

  it('finds mate, scores the final checkmate by rule, and orients scores to White', async () => {
    const game = parseGame('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0')
    const evals = await analyzeGame(game, engine, { depth: 10 })
    expect(evals).toHaveLength(8)
    expect(evals[6].score).toEqual({ kind: 'mate', moves: 1 })
    expect(evals[6].bestMove).toBe('h5f7')
    expect(evals[7].score).toEqual(checkmate('w'))
    expect(evals[7].lines).toEqual([])
  }, 60_000)

  it('scores stalemate as a draw without asking the engine', async () => {
    const stale = parseGame(`[SetUp "1"]
[FEN "7k/4Q3/6K1/8/8/8/8/8 w - - 0 1"]

1. Qf7 1/2-1/2`)
    const evals = await analyzeGame(stale, engine, { depth: 8 })
    expect(stale.positions[1].terminal).toEqual({ kind: 'draw', reason: 'stalemate' })
    expect(evals[1].score).toEqual(cp(0))
    expect(evals[0].score.kind).toBe('mate') // White had mate available instead
  }, 60_000)

  it('handles promotion, en passant and castling in the move history', async () => {
    const game = parseGame('1. e4 Nf6 2. e5 d5 3. exd6 Qxd6 4. Nf3 Bg4 5. Be2 Nc6 6. O-O O-O-O *')
    const evals = await analyzeGame(game, engine, { depth: 8, secondLine: 'none' })
    expect(evals).toHaveLength(game.positions.length)
    expect(evals.every((e) => e.lines.length === 1 && e.bestMove)).toBe(true)
  }, 60_000)

  it('gives identical results with a pool of parallel engines', async () => {
    const game = parseGame('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. Bg5 e6 7. f4 Qb6 *')
    const pool = [createNodeEngine(), createNodeEngine(), createNodeEngine()]
    try {
      const single = await analyzeGame(game, engine, { depth: 10 })
      const parallel = await analyzeGame(game, pool, { depth: 10 })
      expect(parallel).toEqual(single)
    } finally {
      pool.forEach((e) => e.dispose())
    }
  }, 120_000)

  it('stops when cancelled', async () => {
    const game = parseGame('1. d4 d5 2. c4 e6 3. Nc3 Nf6 4. Bg5 Be7 *')
    const ctrl = new AbortController()
    const run = analyzeGame(game, engine, {
      depth: 12,
      signal: ctrl.signal,
      onProgress: (done) => {
        if (done === 2) ctrl.abort()
      },
    })
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  }, 60_000)
})
