import type { ReactNode } from 'react'
import { CLASSIFICATION_LABEL, type Classification } from '../../core/classify/types'

/**
 * Round badge for a move classification: the --class-* colour plus a distinct
 * symbol drawn in --class-icon-text, so the meaning never rests on colour alone.
 */
export function ClassIcon({ type, size = 'sm' }: { type: Classification; size?: 'sm' | 'md' | 'lg' | 'fill' }) {
  return (
    <svg
      className={`class-icon class-icon--${size}`}
      viewBox="0 0 20 20"
      role="img"
      aria-label={CLASSIFICATION_LABEL[type]}
      focusable="false"
    >
      <title>{CLASSIFICATION_LABEL[type]}</title>
      <circle cx="10" cy="10" r="10" style={{ fill: `var(--class-${type})` }} />
      {GLYPHS[type]}
    </svg>
  )
}

const INK = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', style: { stroke: 'var(--class-icon-text)' } } as const
const INK_FILL = { style: { fill: 'var(--class-icon-text)' } } as const

const Dot = () => <circle cx="0" cy="15.1" r="1.45" {...INK_FILL} />
const Exclaim = () => (
  <>
    <path d="M0 4.6V11.2" strokeWidth="2.6" {...INK} />
    <Dot />
  </>
)
const Question = () => (
  <>
    <path d="M-2.7 7.3a2.8 2.8 0 1 1 3.9 2.6c-.85.38-1.2.98-1.2 1.75v.5" strokeWidth="2.3" {...INK} />
    <Dot />
  </>
)
/** Places a glyph drawn around x = 0; scaled glyphs drop slightly to stay centred. */
const At = ({ x, s = 1, children }: { x: number; s?: number; children: ReactNode }) => (
  <g transform={`translate(${x} ${s === 1 ? 0 : 1.2}) scale(${s})`}>{children}</g>
)

const GLYPHS: Record<Classification, ReactNode> = {
  brilliant: (
    <>
      <At x={6.7} s={0.9}><Exclaim /></At>
      <At x={13.3} s={0.9}><Exclaim /></At>
    </>
  ),
  great: <At x={10}><Exclaim /></At>,
  best: (
    <path
      d="M10 3.9 11.59 8.12 16.09 8.32 12.57 11.13 13.76 15.48 10 13 6.24 15.48 7.43 11.13 3.91 8.32 8.41 8.12Z"
      strokeWidth="0.9"
      strokeLinejoin="round"
      style={{ fill: 'var(--class-icon-text)', stroke: 'var(--class-icon-text)' }}
    />
  ),
  excellent: (
    <>
      <path d="M4.6 10.9 7.8 14 13.2 8" strokeWidth="2.4" {...INK} />
      <path d="M15.4 3.6l.75 1.65 1.65.75-1.65.75-.75 1.65-.75-1.65L13 6l1.65-.75Z" {...INK_FILL} />
    </>
  ),
  good: <path d="M5.4 10.3 8.6 13.4 14.6 7" strokeWidth="2.4" {...INK} />,
  // A closed book: solid cover with a curled page block along the bottom.
  book: (
    <>
      <path
        d="M6.6 3.9h7.3a1 1 0 0 1 1 1v8.5H7.4a1.15 1.15 0 0 0 0 2.3h7.5v.9H7.4a2.4 2.4 0 0 1-2.4-2.4V5.5a1.6 1.6 0 0 1 1.6-1.6Z"
        {...INK_FILL}
      />
      <path d="M8 6.6h4.6" strokeWidth="1.2" strokeLinecap="round" style={{ stroke: 'var(--class-book)' }} />
    </>
  ),
  inaccuracy: (
    <>
      <At x={7.2} s={0.88}><Question /></At>
      <At x={13.5} s={0.88}><Exclaim /></At>
    </>
  ),
  mistake: <At x={10.6}><Question /></At>,
  miss: <path d="M6.6 6.6l6.8 6.8M13.4 6.6l-6.8 6.8" strokeWidth="2.5" {...INK} />,
  blunder: (
    <>
      <At x={7} s={0.86}><Question /></At>
      <At x={13.4} s={0.86}><Question /></At>
    </>
  ),
}
