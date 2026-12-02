import type { Classification } from '../classify/types'
import type { MoveReview } from './buildReview'

export interface KeyMoment {
  ply: number
  classification: Classification
  /** Short, plain description for the summary list. */
  title: string
  /** How much the move changed the mover's win% (capped curve, signed: + = gained). */
  swing: number
}

const NOTABLE: Classification[] = ['brilliant', 'great', 'miss', 'mistake', 'blunder']

/**
 * Picks the 3–5 moments most worth jumping to: big swings, missed or allowed
 * mates, and Brilliant/Great finds, spread out across the game.
 */
export function findKeyMoments(moves: MoveReview[], max = 5, min = 3, minGap = 3): KeyMoment[] {
  const scored = moves
    .filter((m) => !m.isBook)
    .map((m) => {
      const sign = m.move.color === 'w' ? 1 : -1
      const swing = (m.whiteWinAfter - m.whiteWinBefore) * sign
      let importance = Math.abs(swing)
      if (m.facts.missedMateIn != null || m.facts.allowsMateIn != null) importance += 15
      if (m.classification === 'brilliant') importance += 30
      if (m.classification === 'great') importance += 12
      if (m.classification === 'blunder') importance += 8
      return { m, swing, importance }
    })
    .sort((a, b) => b.importance - a.importance)

  const picked: typeof scored = []
  const take = (pred: (x: (typeof scored)[number]) => boolean) => {
    for (const x of scored) {
      if (picked.length >= max) return
      if (picked.includes(x) || !pred(x)) continue
      if (picked.some((p) => Math.abs(p.m.ply - x.m.ply) < minGap)) continue
      picked.push(x)
    }
  }
  // Notable classifications first, then fill up to the minimum with the biggest swings.
  take((x) => NOTABLE.includes(x.m.classification))
  if (picked.length < min) take((x) => Math.abs(x.swing) >= 3)

  return picked
    .sort((a, b) => a.m.ply - b.m.ply)
    .map(({ m, swing }) => ({ ply: m.ply, classification: m.classification, title: describe(m), swing }))
}

function describe(m: MoveReview): string {
  const side = m.move.color === 'w' ? 'White' : 'Black'
  const moveText = `${m.move.moveNumber}${m.move.color === 'w' ? '.' : '...'} ${m.move.san}`
  const f = m.facts
  if (f.deliversMate) return `${moveText}: ${side} delivers checkmate`
  switch (m.classification) {
    case 'brilliant':
      return `${moveText}: a brilliant sacrifice by ${side}`
    case 'great':
      return `${moveText}: ${side} finds the only good move`
    case 'miss':
      return f.missedMateIn != null
        ? `${moveText}: ${side} misses mate in ${f.missedMateIn}`
        : `${moveText}: ${side} misses a chance to punish the opponent`
    case 'blunder':
      return f.allowsMateIn != null
        ? `${moveText}: blunder, allows mate in ${f.allowsMateIn}`
        : `${moveText}: ${side} blunders`
    case 'mistake':
      return `${moveText}: a mistake by ${side}`
    default:
      return `${moveText}: the evaluation swings`
  }
}
