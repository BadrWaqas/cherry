export function ProgressBar({ value, label }: { value: number | null; label: string }) {
  const pct = value == null ? null : Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <div className="progress">
      <div
        className={`progress__track ${pct == null ? 'progress__track--indeterminate' : ''}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
      >
        <div className="progress__fill" style={{ width: pct == null ? '30%' : `${pct}%` }} />
      </div>
      <div className="progress__label">
        {label}
        {pct != null && ` · ${pct}%`}
      </div>
    </div>
  )
}
