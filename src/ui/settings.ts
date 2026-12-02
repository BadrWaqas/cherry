import type { EngineStrength } from '../engine/browserEngine'

export interface Settings {
  depth: number
  strength: EngineStrength
}

export const DEFAULT_SETTINGS: Settings = { depth: 16, strength: 'lite' }
export const DEPTH_RANGE = { min: 8, max: 24 } as const

const KEY = 'cherry.settings.v1'

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>
    return {
      depth: clampDepth(Number(raw.depth ?? DEFAULT_SETTINGS.depth)),
      strength: raw.strength === 'full' ? 'full' : 'lite',
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable (private mode): settings just won't persist */
  }
}

export function clampDepth(d: number): number {
  if (!Number.isFinite(d)) return DEFAULT_SETTINGS.depth
  return Math.max(DEPTH_RANGE.min, Math.min(DEPTH_RANGE.max, Math.round(d)))
}
