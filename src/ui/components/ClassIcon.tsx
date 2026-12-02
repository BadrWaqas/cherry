import { CLASSIFICATION_LABEL, CLASSIFICATION_SYMBOL, type Classification } from '../../core/classify/types'

/** Small coloured badge for a move classification. Colours come from --class-* tokens. */
export function ClassIcon({ type, size = 'sm' }: { type: Classification; size?: 'sm' | 'md' }) {
  return (
    <span
      className={`class-icon class-icon--${size}`}
      style={{ background: `var(--class-${type})` }}
      title={CLASSIFICATION_LABEL[type]}
      aria-label={CLASSIFICATION_LABEL[type]}
      role="img"
    >
      {CLASSIFICATION_SYMBOL[type]}
    </span>
  )
}
