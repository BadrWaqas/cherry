import { useState } from 'react'
import { chooseEngine } from '../../engine/browserEngine'
import { clearSavedReviews } from '../hooks/useAnalysis'
import { DEPTH_RANGE, clampDepth, type Settings } from '../settings'
import { ChevronIcon } from './Icons'

/** Analysis settings, folded away under a "Settings" summary. */
export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  const [cleared, setCleared] = useState<'idle' | 'done' | 'failed'>('idle')
  const clear = () =>
    clearSavedReviews().then(
      () => setCleared('done'),
      () => setCleared('failed'),
    )
  return (
    <details className="card settings">
      <summary className="settings__summary">
        <span>Settings</span>
        <span className="settings__current muted">
          Depth {settings.depth} · {settings.strength === 'full' ? 'Full' : 'Lite'} engine
        </span>
        <span className="settings__chevron" aria-hidden="true">
          <ChevronIcon />
        </span>
      </summary>
      <div className="settings__body">
        <div className="settings__fields">
          <label className="settings__field">
            <span>Depth</span>
            <input
              type="number"
              inputMode="numeric"
              min={DEPTH_RANGE.min}
              max={DEPTH_RANGE.max}
              value={settings.depth}
              onChange={(e) => onChange({ ...settings, depth: clampDepth(Number(e.target.value)) })}
            />
          </label>
          <label className="settings__field settings__field--grow">
            <span>Engine</span>
            <select
              value={settings.strength}
              onChange={(e) => onChange({ ...settings, strength: e.target.value === 'full' ? 'full' : 'lite' })}
            >
              <option value="lite">Lite (fast, ~2 MB)</option>
              <option value="full">Full (stronger, ~99 MB download)</option>
            </select>
          </label>
        </div>
        <p className="settings__note muted">
          {chooseEngine(settings.strength).workers} engine(s) will analyse positions in parallel on this device.
        </p>
        <div className="settings__saved">
          <p className="muted">Finished reviews are saved in this browser, so reopening a game is instant.</p>
          <button type="button" onClick={clear}>
            Clear saved reviews
          </button>
          <span role="status" className="muted">
            {cleared === 'done' ? 'Cleared.' : cleared === 'failed' ? 'Couldn’t clear them.' : ''}
          </span>
        </div>
      </div>
    </details>
  )
}
