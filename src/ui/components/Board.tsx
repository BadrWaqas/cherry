import { useMemo } from 'react'
import { Chessboard } from 'react-chessboard'
import { parseUci } from '../../core/chess/notation'
import { useThemeTokens } from '../hooks/useThemeToken'

export interface BoardProps {
  fen: string
  orientation: 'white' | 'black'
  /** Move that led to this position (UCI): highlighted + grey arrow. */
  playedMove?: string | null
  /** What the engine preferred instead (UCI): green arrow. */
  bestMove?: string | null
}

const TOKENS = ['--arrow-played', '--arrow-best'] as const

export function Board({ fen, orientation, playedMove, bestMove }: BoardProps) {
  const colors = useThemeTokens(TOKENS)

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
      arrows.push({ startSquare: from, endSquare: to, color: colors['--arrow-best'] })
    }
    if (playedMove && bestMove && bestMove !== playedMove) {
      const { from, to } = parseUci(playedMove)
      arrows.unshift({ startSquare: from, endSquare: to, color: colors['--arrow-played'] })
    }
    return { arrows, squareStyles }
  }, [playedMove, bestMove, colors])

  return (
    <div className="board">
      <Chessboard
        options={{
          id: 'review-board',
          position: fen,
          boardOrientation: orientation,
          arrows,
          squareStyles,
          allowDragging: false,
          allowDrawingArrows: true,
          clearArrowsOnPositionChange: true,
          animationDurationInMs: 150,
          darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
          lightSquareStyle: { backgroundColor: 'var(--board-light)' },
        }}
      />
    </div>
  )
}
