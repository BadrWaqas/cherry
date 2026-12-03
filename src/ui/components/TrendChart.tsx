import { useRef } from 'react'
import type { TrendPoint } from '../../core/stats/aggregate'

const W = 320
const H = 140
const PAD = { left: 26, right: 8, top: 8, bottom: 14 }

interface Props {
  points: TrendPoint[]
  window: number
  selected: number | null
  onSelect: (i: number) => void
}

/**
 * Accuracy per game, oldest to newest (dots coloured by result), and the
 * moving average as a line. Tap or drag anywhere to pick the nearest game.
 */
export function TrendChart({ points, window, selected, onSelect }: Props) {
  const ref = useRef<SVGSVGElement>(null)
  const n = points.length
  const lowest = Math.min(...points.map((p) => p.accuracy))
  const floor = Math.max(0, Math.min(50, Math.floor((lowest - 5) / 10) * 10))
  const x = (i: number) => PAD.left + (n <= 1 ? (W - PAD.left - PAD.right) / 2 : (i / (n - 1)) * (W - PAD.left - PAD.right))
  const y = (a: number) => PAD.top + (1 - (a - floor) / (100 - floor)) * (H - PAD.top - PAD.bottom)
  const grid = [] as number[]
  for (let v = floor; v <= 100; v += floor >= 50 ? 10 : 20) grid.push(v)
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.average).toFixed(1)}`).join('')

  const pick = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box || n === 0) return
    const vx = ((clientX - box.left) / box.width) * W
    const i = n <= 1 ? 0 : Math.round(((vx - PAD.left) / (W - PAD.left - PAD.right)) * (n - 1))
    onSelect(Math.max(0, Math.min(n - 1, i)))
  }
  const avg = points.length ? points[points.length - 1].average : null

  return (
    <svg
      ref={ref}
      className="trend"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Accuracy in ${n} games, oldest to newest.${avg != null ? ` Latest ${window}-game average ${avg.toFixed(1)}.` : ''}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pick(e.clientX)
      }}
      onPointerMove={(e) => e.buttons && pick(e.clientX)}
    >
      {grid.map((v) => (
        <g key={v}>
          <line className="trend__grid" x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
          <text className="trend__axis" x={PAD.left - 5} y={y(v) + 3} textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {selected != null && points[selected] && <line className="trend__cursor" x1={x(selected)} x2={x(selected)} y1={PAD.top} y2={H - PAD.bottom} />}
      {points.map((p, i) => (
        <circle key={p.gameId} className={`trend__dot trend__dot--${p.outcome}`} cx={x(i)} cy={y(p.accuracy)} r={selected === i ? 4.5 : 3} />
      ))}
      {n > 1 && <path className="trend__line" d={line} />}
      <text className="trend__axis" x={PAD.left} y={H - 2}>
        oldest
      </text>
      <text className="trend__axis" x={W - PAD.right} y={H - 2} textAnchor="end">
        newest
      </text>
    </svg>
  )
}
