import { useMemo, useRef } from 'react'
import { Chessboard, defaultArrowOptions } from 'react-chessboard'
import { parseUci } from '../../core/chess/notation'
import { useThemeTokens } from '../hooks/useThemeToken'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** Move that led to this position (UCI): highlighted, plus a rosé arrow when the engine preferred another move. */
  playedMove?: string | null
  /** What the engine preferred instead (UCI): green arrow. */
  bestMove?: string | null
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

export function Board({ fen, orientation, playedMove, bestMove, onSwipe }: BoardProps) {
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
      className="board"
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
    </div>
  )
}
