/**
 * Clock times from a PGN: the time control header and the [%clk h:mm:ss]
 * comment Chess.com and Lichess write after every move (the mover's time
 * left once the move was made).
 */

export interface TimeControl {
  /** Starting time per player, in seconds. */
  base: number
  /** Seconds added after each move. */
  increment: number
}

/**
 * "600", "180+2" or Lichess's "180+0". Daily games ("1/86400") and games
 * without a clock ("-") return null: their clocks run in days, so "low on
 * time" means nothing there.
 */
export function parseTimeControl(header: string | undefined): TimeControl | null {
  const m = /^(\d+)(?:\+(\d+))?$/.exec(header?.trim() ?? '')
  if (!m) return null
  const base = Number(m[1])
  if (base <= 0) return null
  return { base, increment: Number(m[2] ?? 0) }
}

/** "0:09:59.9" → 599.9 seconds (hours may run past 24). */
export function parseClock(text: string): number | null {
  const m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(text.trim())
  if (!m) return null
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

const SAN = /^(?:[NBRQK]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[NBRQ])?|O-O(?:-O)?|0-0(?:-0)?)[+#]?[!?]*$/
const RESULT = /^(?:1-0|0-1|1\/2-1\/2|\*)$/

/**
 * The clock reading after each main-line move (index 0 = first move), or
 * null for a move without one. Variations and their comments are skipped.
 * Returns null if the movetext can't be read move for move.
 */
export function parseClocks(pgn: string): (number | null)[] | null {
  const text = pgn.replace(/\r\n?/g, '\n')
  // Skip the tag section: the lines at the top that are [Tag "value"].
  const lines = text.split('\n')
  let start = 0
  while (start < lines.length && (lines[start].trim() === '' || /^\s*\[\w+\s+".*"\]\s*$/.test(lines[start]))) start++
  const body = lines.slice(start).join('\n')

  const clocks: (number | null)[] = []
  let depth = 0
  let token = ''
  const flush = () => {
    let t = token
    token = ''
    if (!t) return
    t = t.replace(/^\d+\.+/, '') // "12." or "12..." glued to the move
    if (!t || depth > 0 || RESULT.test(t) || t.startsWith('$') || /^\d+\.*$/.test(t)) return
    if (!SAN.test(t)) throw new Error(`Unexpected token ${t}`)
    clocks.push(null)
  }
  try {
    for (let i = 0; i < body.length; i++) {
      const ch = body[i]
      if (ch === '{') {
        flush()
        const end = body.indexOf('}', i + 1)
        const comment = body.slice(i + 1, end < 0 ? body.length : end)
        i = end < 0 ? body.length : end
        if (depth === 0 && clocks.length > 0) {
          const m = /\[%clk\s+([\d:.]+)\]/.exec(comment)
          if (m) clocks[clocks.length - 1] = parseClock(m[1])
        }
      } else if (ch === ';') {
        flush()
        const end = body.indexOf('\n', i + 1)
        i = end < 0 ? body.length : end
      } else if (ch === '(') {
        flush()
        depth++
      } else if (ch === ')') {
        flush()
        depth = Math.max(0, depth - 1)
      } else if (/\s/.test(ch)) {
        flush()
      } else {
        token += ch
      }
    }
    flush()
  } catch {
    return null
  }
  return clocks
}

/**
 * Seconds the mover had on the clock when the move began: their reading
 * after their previous move, or the starting time for their first move.
 * `ply` is 1-based. Null when the reading is missing.
 */
export function clockBeforeMove(clocks: readonly (number | null)[], ply: number, tc: TimeControl): number | null {
  if (ply <= 2) return tc.base
  return clocks[ply - 3] ?? null
}

/** "Low on time": under this share of the starting time when the move began. */
export const LOW_TIME_SHARE = 0.1

export function lowTimeThreshold(tc: TimeControl): number {
  return tc.base * LOW_TIME_SHARE
}

/**
 * For each move (index 0 = ply 1): true if the mover was low on time when the
 * move began, false if not, null if unknown (no clock data, or a daily game).
 */
export function lowTimeFlags(pgn: string, timeControlHeader: string | undefined, moveCount: number): (boolean | null)[] {
  const unknown = () => new Array<boolean | null>(moveCount).fill(null)
  const tc = parseTimeControl(timeControlHeader)
  if (!tc) return unknown()
  const clocks = parseClocks(pgn)
  if (!clocks || clocks.length !== moveCount || clocks.every((c) => c == null)) return unknown()
  const limit = lowTimeThreshold(tc)
  return clocks.map((_, i) => {
    const left = clockBeforeMove(clocks, i + 1, tc)
    return left == null ? null : left < limit
  })
}
