import { useRef, type KeyboardEvent, type ReactNode } from 'react'

interface TabsProps<T extends string> {
  /** [value, label] pairs, in order. */
  tabs: readonly (readonly [T, string])[]
  value: T
  onChange: (value: T) => void
  /** Accessible name for the tab list. */
  label: string
  /** Prefix for the tab and panel ids (unique on the page). */
  idBase: string
  className?: string
}

/**
 * ARIA tabs: ←/→ move between tabs (and select them), Home/End jump to the
 * ends, Tab moves into the panel. Pair each value with a <TabPanel>.
 */
export function Tabs<T extends string>({ tabs, value, onChange, label, idBase, className = '' }: TabsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const onKeyDown = (e: KeyboardEvent, i: number) => {
    const n = tabs.length
    const next = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key]
    if (next == null) return
    e.preventDefault()
    e.stopPropagation() // these keys also step through moves on the review screen
    onChange(tabs[next][0])
    refs.current[next]?.focus()
  }
  return (
    <div className={`tabs ${className}`} role="tablist" aria-label={label}>
      {tabs.map(([t, text], i) => (
        <button
          key={t}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="tab"
          id={`${idBase}-tab-${t}`}
          aria-controls={`${idBase}-panel-${t}`}
          aria-selected={value === t}
          tabIndex={value === t ? 0 : -1}
          className="tab"
          onClick={() => onChange(t)}
          onKeyDown={(e) => onKeyDown(e, i)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

export function TabPanel({ idBase, value, className = '', children }: { idBase: string; value: string; className?: string; children: ReactNode }) {
  return (
    <div className={`tab-panel ${className}`} role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`}>
      {children}
    </div>
  )
}
