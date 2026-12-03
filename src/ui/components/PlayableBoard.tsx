import { Chess, type Square } from 'chess.js'
import { useMemo, useState } from 'react'
import { Chessboard } from 'react-chessboard'
import { parseUci } from '../../core/chess/notation'
import type { Classification } from '../../core/classify/types'
import { useThemeTokens } from '../hooks/useThemeToken'
import { SquareBadge } from './Board'
import { ARROW_OPTIONS, BOARD_LOOK, TOKENS } from './boardLook'

export interface PlayableBoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** The side to move can move (drag, or tap a piece and then a square). */
  enabled: boolean
  /** Called with a move; return true if it was taken. */
  onMove: (from: string, to: string) => boolean
  /** Last move shown (highlighted). */
  lastMove?: string | null
  /** Green arrow for the engine's move (when the answer is shown). */
  arrow?: string | null
  /** Square to point at (the hint). */
  hint?: string | null
  badge?: { square: string; type: Classification } | null
}

/** The board used to retry a move: same look as the review, but playable. */
export function PlayableBoard({ fen, orientation, enabled, onMove, lastMove, arrow, hint, badge }: PlayableBoardProps) {
  const tokens = useThemeTokens(TOKENS)
  const animationMs = Number.parseFloat(tokens['--transition-piece']) || 0
  const [selected, setSelected] = useState<{ fen: string; square: string } | null>(null)
  const from = enabled && selected?.fen === fen ? selected.square : null

  const board = useMemo(() => new Chess(fen), [fen])
  const turn = board.turn()
  const targets = useMemo(
    () => (from ? board.moves({ square: from as Square, verbose: true }) : []),
    [board, from],
  )

  const squareStyles = useMemo(() => {
    const styles: Record<string, React.CSSProperties> = {}
    if (lastMove) {
      const { from: a, to: b } = parseUci(lastMove)
      styles[a] = { background: 'var(--board-highlight)' }
      styles[b] = { background: 'var(--board-highlight)' }
    }
    if (hint) styles[hint] = { ...styles[hint], boxShadow: 'inset 0 0 0 4px var(--color-ember)', background: 'var(--board-hint)' }
    if (from) styles[from] = { ...styles[from], background: 'var(--board-highlight)' }
    for (const m of targets) {
      styles[m.to] = {
        ...styles[m.to],
        backgroundImage: m.captured
          ? 'radial-gradient(circle, transparent 58%, var(--board-target) 60%)'
          : 'radial-gradient(circle, var(--board-target) 22%, transparent 24%)',
      }
    }
    return styles
  }, [lastMove, hint, from, targets])

  const arrows = useMemo(() => {
    if (!arrow) return []
    const { from: a, to: b } = parseUci(arrow)
    return [{ startSquare: a, endSquare: b, color: tokens['--arrow-best'] }]
  }, [arrow, tokens])

  const ownPiece = (square: string) => board.get(square as Square)?.color === turn

  const tap = (square: string) => {
    if (!enabled) return
    if (from && targets.some((m) => m.to === square)) {
      setSelected(null)
      onMove(from, square)
      return
    }
    setSelected(ownPiece(square) && square !== from ? { fen, square } : null)
  }

  return (
    <div className={`board board--play${enabled ? '' : ' is-locked'}`}>
      <Chessboard
        options={{
          id: 'retry-board',
          position: fen,
          boardOrientation: orientation,
          arrows,
          arrowOptions: ARROW_OPTIONS,
          squareStyles,
          allowDragging: enabled,
          allowDrawingArrows: false,
          dragActivationDistance: 4,
          canDragPiece: ({ square }) => enabled && square != null && ownPiece(square),
          onPieceDrag: ({ square }) => square && setSelected({ fen, square }),
          onPieceDrop: ({ sourceSquare, targetSquare }) => {
            setSelected(null)
            if (!enabled || !targetSquare || targetSquare === sourceSquare) return false
            return onMove(sourceSquare, targetSquare)
          },
          onSquareClick: ({ square }) => tap(square),
          animationDurationInMs: animationMs,
          showAnimations: animationMs > 0,
          ...BOARD_LOOK,
        }}
      />
      {badge && <SquareBadge key={`${fen}|${badge.square}`} {...badge} orientation={orientation} />}
    </div>
  )
}
