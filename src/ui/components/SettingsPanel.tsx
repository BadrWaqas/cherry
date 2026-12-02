import { chooseEngine } from '../../engine/browserEngine'
import { DEPTH_RANGE, clampDepth, type Settings } from '../settings'

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) {
  return (
    <fieldset className="settings">
      <legend>Analysis settings</legend>
      <label>
        Depth{' '}
        <input
          type="number"
          min={DEPTH_RANGE.min}
          max={DEPTH_RANGE.max}
          value={settings.depth}
          onChange={(e) => onChange({ ...settings, depth: clampDepth(Number(e.target.value)) })}
        />
      </label>
      <label>
        Engine{' '}
        <select
          value={settings.strength}
          onChange={(e) => onChange({ ...settings, strength: e.target.value === 'full' ? 'full' : 'lite' })}
        >
          <option value="lite">Lite (fast, ~2 MB)</option>
          <option value="full">Full (stronger, ~99 MB download)</option>
        </select>
      </label>
      <p className="settings__note muted">
        {chooseEngine(settings.strength).workers} engine(s) will analyse positions in parallel on this device.
      </p>
    </fieldset>
  )
}
