import { useEffect, useRef } from 'react'
import type { MoveReview } from '../../core/review/buildReview'
import { ClassIcon } from './ClassIcon'

interface Props {
  moves: MoveReview[]
  /** Current position index (0 = start, k = after move k). */
  ply: number
  onSelect: (ply: number) => void
}

export function MoveList({ moves, ply, onSelect }: Props) {
  const listRef = useRef<HTMLOListElement>(null)
  const activeRef = useRef<HTMLButtonElement>(null)

  // Keep the current move in view, scrolling only the list's own box (when it has one).
  // Scrolling the page instead would push the board away on phones.
  useEffect(() => {
    const box = listRef.current?.parentElement
    const active = activeRef.current
    if (!box || box.scrollHeight <= box.clientHeight) return
    if (!active) {
      box.scrollTop = 0
      return
    }
    const boxRect = box.getBoundingClientRect()
    const rect = active.getBoundingClientRect()
    const margin = rect.height
    if (rect.top < boxRect.top + margin) box.scrollTop -= boxRect.top + margin - rect.top
    else if (rect.bottom > boxRect.bottom - margin) box.scrollTop += rect.bottom - (boxRect.bottom - margin)
  }, [ply])

  // Group into rows by move number; a game may start with Black to move.
  const rows: { number: number; white?: MoveReview; black?: MoveReview }[] = []
  for (const m of moves) {
    let row = rows.at(-1)
    if (!row || row.number !== m.move.moveNumber || (m.move.color === 'w' && row.white)) {
      row = { number: m.move.moveNumber }
      rows.push(row)
    }
    if (m.move.color === 'w') row.white = m
    else row.black = m
  }

  const cell = (m?: MoveReview) =>
    m ? (
      <button
        ref={m.ply === ply ? activeRef : undefined}
        className={`move-list__move ${m.ply === ply ? 'is-active' : ''} ${m.provisional ? 'is-provisional' : ''}`}
        onClick={() => onSelect(m.ply)}
        aria-current={m.ply === ply ? 'true' : undefined}
      >
        <ClassIcon type={m.classification} />
        <span>{m.move.san}</span>
        {m.provisional && (
          <span className="provisional-mark" title="Quick estimate, still being refined" aria-label="(quick estimate)">
            ~
          </span>
        )}
      </button>
    ) : (
      <span className="move-list__empty">{'…'}</span>
    )

  return (
    <ol className="move-list" ref={listRef} aria-label="Moves">
      {rows.map((r) => (
        <li key={`${r.number}-${r.white?.ply ?? r.black?.ply}`} className="move-list__row">
          <span className="move-list__number">{r.number}.</span>
          {cell(r.white)}
          {cell(r.black)}
        </li>
      ))}
    </ol>
  )
}
