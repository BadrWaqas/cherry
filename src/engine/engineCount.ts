export type EngineStrength = 'lite' | 'full'

/**
 * How many engines to run side by side. Leave a core for the page. Phones get
 * at most 4: most have 4 fast and 4 slow cores (the Galaxy A54 among them),
 * and in testing a 5th or 6th engine gained little or nothing while engines
 * on slow cores held up the end of the analysis. More than 6 doesn't help on
 * desktops either. The full network uses ~100 MB per engine, so it gets 2.
 */
export function engineCount(strength: EngineStrength, cores: number, mobile: boolean): number {
  const max = strength === 'full' ? 2 : mobile ? 4 : 6
  return Math.max(1, Math.min(cores - 1, max))
}

export function isMobileDevice(): boolean {
  const hint = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile
  return hint ?? /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
}
