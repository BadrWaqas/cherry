import { useRef } from 'react'
import type { MoveReview } from '../../core/review/buildReview'
import type { Classification } from '../../core/classify/types'

const MARKED: Classification[] = ['brilliant', 'great', 'miss', 'mistake', 'blunder']

interface Props {
  /** White win% per position (index 0 = start). */
  whiteWin: number[]
  moves: MoveReview[]
  /** Current position index. */
  ply: number
  onSelect: (ply: number) => void
}

/** Win% over the whole game. Click (or drag) anywhere to jump to that position. */
export function EvalGraph({ whiteWin, moves, ply, onSelect }: Props) {
  const ref = useRef<SVGSVGElement>(null)
  const W = 1000
  const H = 120
  const n = Math.max(1, whiteWin.length - 1)
  const x = (i: number) => (i / n) * W
  const y = (w: number) => H - (w / 100) * H

  const line = whiteWin.map((w, i) => `${x(i).toFixed(1)},${y(w).toFixed(1)}`).join(' ')
  const area = `0,${H} ${line} ${W},${H}`

  const pick = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    const i = Math.round(((clientX - rect.left) / rect.width) * n)
    onSelect(Math.max(0, Math.min(n, i)))
  }

  return (
    <svg
      ref={ref}
      className="eval-graph"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      role="slider"
      aria-label="Evaluation graph"
      aria-valuemin={0}
      aria-valuemax={n}
      aria-valuenow={ply}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pick(e.clientX)
      }}
      onPointerMove={(e) => {
        if (e.buttons === 1) pick(e.clientX)
      }}
    >
      <rect className="eval-graph__black" x={0} y={0} width={W} height={H} />
      <polygon className="eval-graph__white" points={area} />
      <line className="eval-graph__mid" x1={0} x2={W} y1={H / 2} y2={H / 2} />
      {moves
        .filter((m) => MARKED.includes(m.classification))
        .map((m) => (
          <circle
            key={m.ply}
            cx={x(m.ply)}
            cy={y(m.whiteWinAfter)}
            r={6}
            style={{ fill: `var(--class-${m.classification})` }}
            vectorEffect="non-scaling-stroke"
          >
            <title>{`${m.move.moveNumber}${m.move.color === 'w' ? '.' : '...'} ${m.move.san}: ${m.classification}`}</title>
          </circle>
        ))}
      <line className="eval-graph__cursor" x1={x(ply)} x2={x(ply)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
