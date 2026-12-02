import type { EngineLine, EngineScore } from './types'

export interface InfoLine {
  depth: number
  multipv: number
  score: EngineScore
  /** "lowerbound"/"upperbound" scores come from aspiration-window fails and aren't final. */
  bound: 'exact' | 'lower' | 'upper'
  pv: string[]
}

/** Parses a UCI "info" line. Returns null unless it carries depth, score and pv. */
export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null
  const t = line.split(/\s+/)
  let depth: number | null = null
  let multipv = 1
  let score: EngineScore | null = null
  let bound: InfoLine['bound'] = 'exact'
  let pv: string[] | null = null

  for (let i = 1; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = Number(t[++i])
        break
      case 'multipv':
        multipv = Number(t[++i])
        break
      case 'score': {
        const kind = t[++i]
        const value = Number(t[++i])
        if (kind === 'cp') score = { cp: value }
        else if (kind === 'mate') score = { mate: value }
        if (t[i + 1] === 'lowerbound' || t[i + 1] === 'upperbound') {
          bound = t[i + 1] === 'lowerbound' ? 'lower' : 'upper'
          i++
        }
        break
      }
      case 'pv':
        pv = t.slice(i + 1).filter(Boolean)
        i = t.length
        break
      case 'string':
        return null // free-form engine message
    }
  }
  if (depth == null || score == null || pv == null || pv.length === 0) return null
  return { depth, multipv, score, bound, pv }
}

/** Parses "bestmove e2e4 ponder e7e5" → "e2e4" ("(none)" → null). */
export function parseBestMove(line: string): string | null | undefined {
  const m = /^bestmove\s+(\S+)/.exec(line)
  if (!m) return undefined
  return m[1] === '(none)' ? null : m[1]
}

/**
 * Collects info lines for one search and returns the final line for each
 * multipv slot. Bound (non-exact) scores are skipped so a fail-high/low
 * guess never becomes the reported evaluation.
 */
export class LineCollector {
  private lines = new Map<number, EngineLine>()

  push(info: InfoLine): void {
    if (info.bound !== 'exact') return
    const prev = this.lines.get(info.multipv)
    if (prev && prev.depth > info.depth) return
    this.lines.set(info.multipv, { multipv: info.multipv, depth: info.depth, score: info.score, pv: info.pv })
  }

  /** Best-first lines; slots from a shallower iteration than line 1 are dropped. */
  result(): EngineLine[] {
    const all = [...this.lines.values()].sort((a, b) => a.multipv - b.multipv)
    if (all.length === 0) return []
    const top = all[0].depth
    return all.filter((l) => l.depth >= top - 1)
  }
}
