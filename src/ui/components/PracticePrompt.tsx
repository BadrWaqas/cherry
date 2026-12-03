import { TargetIcon } from './Icons'

interface Props {
  count: number
  /** The final analysis is still running (practice uses final labels only). */
  waiting: boolean
  /** "my" or "White's" / "Black's". */
  who: string
  withInaccuracies: boolean
  onToggleInaccuracies: (on: boolean) => void
  onStart: () => void
}

/** "Practice my mistakes": replay every Mistake, Miss and Blunder of one side. */
export function PracticePrompt({ count, waiting, who, withInaccuracies, onToggleInaccuracies, onStart }: Props) {
  return (
    <section className="card practice-prompt" aria-label="Practice">
      <div className="practice-prompt__text">
        <b>Practice {who} mistakes</b>
        <span className="muted">
          {waiting
            ? 'Available when the full analysis finishes.'
            : count === 0
              ? `No ${withInaccuracies ? 'inaccuracies, ' : ''}mistakes, misses or blunders to practise. Flip the board for the other side.`
              : `Find a better move in ${count} position${count === 1 ? '' : 's'}. Flip the board to practise the other side.`}
        </span>
      </div>
      <label className="practice-prompt__toggle">
        <input type="checkbox" checked={withInaccuracies} onChange={(e) => onToggleInaccuracies(e.target.checked)} />
        Include inaccuracies
      </label>
      <button className="primary" onClick={onStart} disabled={waiting || count === 0}>
        <TargetIcon />
        Practice{count > 0 && !waiting ? ` (${count})` : ''}
      </button>
    </section>
  )
}
