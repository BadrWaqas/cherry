/** Raw engine score, relative to the side to move (as UCI reports it). */
export type EngineScore = { cp: number } | { mate: number }

export interface EngineLine {
  /** 1 = best line. */
  multipv: number
  depth: number
  score: EngineScore
  /** Principal variation in UCI notation. */
  pv: string[]
}

export interface EngineResult {
  /** Lines sorted best first (fewer than requested if few legal moves). */
  lines: EngineLine[]
  bestMove: string | null
  depth: number
}

export interface AnalyseRequest {
  /** Game start FEN; `moves` are replayed from here so the engine sees repetitions. */
  startFen: string
  moves: readonly string[]
  depth: number
  /** Search this many nodes instead of to a fixed depth (Lichess uses ~1,000,000). */
  nodes?: number
  multiPv: number
  /** Only consider these root moves (UCI `searchmoves`), e.g. to find the best of the other moves. */
  searchMoves?: readonly string[]
}

/** Anything that can evaluate a chess position (browser worker, Node, or a test fake). */
export interface Engine {
  readonly name: string
  init(): Promise<void>
  /** Clears the hash so results don't depend on previously analysed games. */
  newGame(): Promise<void>
  analyse(req: AnalyseRequest, signal?: AbortSignal): Promise<EngineResult>
  dispose(): void
}

/** Line-based transport to a UCI process (Web Worker, Node module, etc.). */
export interface UciTransport {
  send(command: string): void
  onLine(listener: (line: string) => void): void
  /** Called if the engine process dies (crash, failed download, ...). */
  onError?(listener: (message: string) => void): void
  terminate(): void
}
