import { useMemo, useRef } from 'react'
import { Chessboard, defaultArrowOptions } from 'react-chessboard'
import { parseUci } from '../../core/chess/notation'
import type { Classification } from '../../core/classify/types'
import { useThemeTokens } from '../hooks/useThemeToken'
import { ClassIcon } from './ClassIcon'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** Move that led to this position (UCI): highlighted, plus a rosé arrow when the engine preferred another move. */
  playedMove?: string | null
  /** What the engine preferred instead (UCI): green arrow. */
  bestMove?: string | null
  /** Classification badge on the top-right corner of a square (the square the piece moved to). */
  badge?: { square: string; type: Classification } | null
  /** Showing a line that wasn't played (framed, so it isn't mistaken for the game). */
  preview?: boolean
  /** Swipe left / right on the board (touch and pen only). */
  onSwipe?: (direction: 'prev' | 'next') => void
}

const TOKENS = ['--arrow-played', '--arrow-best', '--transition-piece'] as const

// Solid arrows: the library's default 65% opacity washes them out on the light squares.
// The dark outline that keeps them visible on every square is a CSS drop-shadow (app.css).
const ARROW_OPTIONS = { ...defaultArrowOptions, opacity: 1, activeOpacity: 0.85 }

const NOTATION = { fontSize: 'clamp(9px, 2.4vw, 12px)', fontWeight: 600, fontFamily: 'var(--font-sans)' } as const

/** A horizontal swipe has to travel this far and be clearly more sideways than up or down. */
const SWIPE_MIN_PX = 40

export function Board({ fen, orientation, playedMove, bestMove, badge, preview, onSwipe }: BoardProps) {
  const tokens = useThemeTokens(TOKENS)
  const animationMs = Number.parseFloat(tokens['--transition-piece']) || 0

  const { arrows, squareStyles } = useMemo(() => {
    const arrows: { startSquare: string; endSquare: string; color: string }[] = []
    const squareStyles: Record<string, React.CSSProperties> = {}
    if (playedMove) {
      const { from, to } = parseUci(playedMove)
      squareStyles[from] = { background: 'var(--board-highlight)' }
      squareStyles[to] = { background: 'var(--board-highlight)' }
    }
    if (bestMove && bestMove !== playedMove) {
      const { from, to } = parseUci(bestMove)
      arrows.push({ startSquare: from, endSquare: to, color: tokens['--arrow-best'] })
    }
    if (playedMove && bestMove && bestMove !== playedMove) {
      const { from, to } = parseUci(playedMove)
      arrows.unshift({ startSquare: from, endSquare: to, color: tokens['--arrow-played'] })
    }
    return { arrows, squareStyles }
  }, [playedMove, bestMove, tokens])

  const start = useRef<{ x: number; y: number; id: number } | null>(null)

  return (
    <div
      className={`board${preview ? ' board--preview' : ''}`}
      onPointerDown={(e) => {
        if (e.pointerType !== 'mouse') start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
      }}
      onPointerUp={(e) => {
        const s = start.current
        start.current = null
        if (!s || s.id !== e.pointerId || !onSwipe) return
        const dx = e.clientX - s.x
        const dy = e.clientY - s.y
        if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) onSwipe(dx < 0 ? 'next' : 'prev')
      }}
      onPointerCancel={() => (start.current = null)}
    >
      <Chessboard
        options={{
          id: 'review-board',
          position: fen,
          boardOrientation: orientation,
          arrows,
          arrowOptions: ARROW_OPTIONS,
          squareStyles,
          allowDragging: false,
          allowDrawingArrows: true,
          clearArrowsOnPositionChange: true,
          animationDurationInMs: animationMs,
          showAnimations: animationMs > 0,
          darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
          lightSquareStyle: { backgroundColor: 'var(--board-light)' },
          darkSquareNotationStyle: { color: 'var(--board-coord-on-dark)' },
          lightSquareNotationStyle: { color: 'var(--board-coord-on-light)' },
          alphaNotationStyle: { ...NOTATION, position: 'absolute', bottom: 1, right: 4, userSelect: 'none' },
          numericNotationStyle: { ...NOTATION, position: 'absolute', top: 2, left: 3, userSelect: 'none' },
        }}
      />
      {badge && <SquareBadge key={`${fen}|${badge.square}`} {...badge} orientation={orientation} />}
    </div>
  )
}

/**
 * Drawn on a layer above the board rather than inside a square, so the
 * neighbouring squares can't cover it and it can overhang the square's corner
 * (CSS keeps it inside the board on the edge files and ranks).
 */
function SquareBadge({ square, type, orientation }: { square: string; type: Classification; orientation: 'white' | 'black' }) {
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1])
  const col = orientation === 'white' ? file : 7 - file
  const row = orientation === 'white' ? 8 - rank : rank - 1
  return (
    <div className="board__badge" style={{ '--col': col, '--row': row } as React.CSSProperties} aria-hidden="true">
      <ClassIcon type={type} size="fill" />
    </div>
  )
}
