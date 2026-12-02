import { useEffect, useState } from 'react'

/**
 * Reads a CSS custom property from :root. Needed where a library takes plain
 * colour strings (e.g. board arrows drawn as SVG attributes) instead of CSS.
 */
export function useThemeTokens<T extends string>(names: readonly T[]): Record<T, string> {
  const read = () =>
    Object.fromEntries(
      names.map((n) => [n, getComputedStyle(document.documentElement).getPropertyValue(n).trim()]),
    ) as Record<T, string>
  const [values, setValues] = useState(read)
  useEffect(() => {
    // Re-read when the theme changes (data-theme / class on <html>).
    const obs = new MutationObserver(() => setValues(read()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
    return () => obs.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [names.join('|')])
  return values
}
