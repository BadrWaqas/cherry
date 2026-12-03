import { defaultArrowOptions } from 'react-chessboard'

/** Shared by the review board and the board used for retries. */
export const TOKENS = ['--arrow-played', '--arrow-best', '--transition-piece'] as const

// Solid arrows: the library's default 65% opacity washes them out on the light squares.
// The dark outline that keeps them visible on every square is a CSS drop-shadow (app.css).
export const ARROW_OPTIONS = { ...defaultArrowOptions, opacity: 1, activeOpacity: 0.85 }

export const NOTATION = { fontSize: 'clamp(9px, 2.4vw, 12px)', fontWeight: 600, fontFamily: 'var(--font-sans)' } as const

/** Square colours and coordinates, shared with the board used for retries. */
export const BOARD_LOOK = {
  darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
  lightSquareStyle: { backgroundColor: 'var(--board-light)' },
  darkSquareNotationStyle: { color: 'var(--board-coord-on-dark)' },
  lightSquareNotationStyle: { color: 'var(--board-coord-on-light)' },
  alphaNotationStyle: { ...NOTATION, position: 'absolute', bottom: 1, right: 4, userSelect: 'none' },
  numericNotationStyle: { ...NOTATION, position: 'absolute', top: 2, left: 3, userSelect: 'none' },
} as const
