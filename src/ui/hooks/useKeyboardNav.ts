import { useEffect } from 'react'

export interface NavHandlers {
  prev: () => void
  next: () => void
  first: () => void
  last: () => void
  flip?: () => void
  /** Escape: leave a side view (the best line) and go back to the game. */
  exit?: () => void
}

/** ← → step through moves, Home/End (or ↑/↓) jump to the ends, F flips the board, Esc goes back to the game. */
export function useKeyboardNav(h: NavHandlers): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (e.altKey || e.ctrlKey || e.metaKey) return
      const action: Record<string, (() => void) | undefined> = {
        ArrowLeft: h.prev,
        ArrowRight: h.next,
        ArrowUp: h.first,
        Home: h.first,
        ArrowDown: h.last,
        End: h.last,
        f: h.flip,
        Escape: h.exit,
      }
      const fn = action[e.key]
      if (fn) {
        e.preventDefault()
        fn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [h])
}
