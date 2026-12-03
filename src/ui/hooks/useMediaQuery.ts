import { useSyncExternalStore } from 'react'

/** True while the CSS media query matches; updates when it changes (rotate, resize). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query)
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}

/** Two-column review layout (must match the breakpoint in app.css). */
export const WIDE_QUERY = '(min-width: 960px)'
