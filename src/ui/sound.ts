/**
 * Move sounds, synthesised with the Web Audio API (no audio files): a soft
 * wooden tock for a move, a sharper double knock for a capture, two tocks for
 * castling, a small bell for check and a rising three-note chime for a
 * promotion.
 *
 * Browsers only let a page start audio after a user gesture, so the audio
 * context is created (or resumed) on the first tap, click or key press.
 */

export type SoundKind = 'move' | 'capture' | 'castle' | 'check' | 'promote'

/** The sound for a move, read from its SAN. Check wins over everything else. */
export function soundForSan(san: string): SoundKind {
  if (/[+#]/.test(san)) return 'check'
  if (san.includes('=')) return 'promote'
  if (san.startsWith('O-O')) return 'castle'
  if (san.includes('x')) return 'capture'
  return 'move'
}

const KEY = 'cherry.sound.v1'

export function loadSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveSoundOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* storage unavailable (private mode): the choice just won't persist */
  }
}

/** Where sounds are drawn: an audio context, its output chain and a buffer of white noise. */
interface Voice {
  c: BaseAudioContext
  out: AudioNode
  noise: AudioBuffer
}

/** Everything goes through a gentle low-pass and a master volume. */
export function createVoice(c: BaseAudioContext): Voice {
  const out = new BiquadFilterNode(c, { type: 'lowpass', frequency: 7000 })
  out.connect(new GainNode(c, { gain: 0.55 })).connect(c.destination)
  const noise = new AudioBuffer({ length: Math.round(c.sampleRate * 0.25), sampleRate: c.sampleRate })
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return { c, out, noise }
}

let ctx: AudioContext | null = null
let voice: Voice | null = null
let lastPlayed = 0

function audio(): Voice | null {
  if (typeof AudioContext === 'undefined') return null
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' })
    voice = createVoice(ctx)
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return voice
}

/**
 * Creates or resumes the audio context inside the user's first gesture (iOS
 * Safari only allows it there). Call once at startup.
 */
export function unlockAudioOnGesture(isOn: () => boolean): void {
  if (typeof window === 'undefined') return
  const events = ['pointerdown', 'keydown', 'touchend'] as const
  const unlock = () => {
    if (!isOn()) return
    audio()
    if (ctx?.state === 'running') events.forEach((e) => window.removeEventListener(e, unlock, true))
  }
  events.forEach((e) => window.addEventListener(e, unlock, { capture: true, passive: true }))
}

/** A short knock of wood: filtered noise for the click, a falling sine for the body. */
function tock({ c, out, noise }: Voice, t: number, { pitch = 190, bright = 1600, level = 0.5, length = 0.075 } = {}) {
  const click = new AudioBufferSourceNode(c, { buffer: noise })
  const band = new BiquadFilterNode(c, { type: 'bandpass', frequency: bright, Q: 1.1 })
  const clickGain = new GainNode(c, { gain: 0 })
  clickGain.gain.setValueAtTime(0, t)
  clickGain.gain.linearRampToValueAtTime(level, t + 0.002)
  clickGain.gain.exponentialRampToValueAtTime(0.001, t + length * 0.6)
  click.connect(band).connect(clickGain).connect(out)
  click.start(t, Math.random() * 0.15)
  click.stop(t + length)

  const body = new OscillatorNode(c, { type: 'sine', frequency: pitch * 1.25 })
  body.frequency.exponentialRampToValueAtTime(pitch, t + 0.03)
  const bodyGain = new GainNode(c, { gain: 0 })
  bodyGain.gain.setValueAtTime(0, t)
  bodyGain.gain.linearRampToValueAtTime(level * 0.9, t + 0.003)
  bodyGain.gain.exponentialRampToValueAtTime(0.001, t + length * 1.3)
  body.connect(bodyGain).connect(out)
  body.start(t)
  body.stop(t + length * 1.4)
}

/** A soft bell note: a triangle wave with a quiet overtone, fading out. */
function chime({ c, out }: Voice, t: number, freq: number, level: number, length: number) {
  for (const [mult, share] of [[1, 1], [2.01, 0.25]] as const) {
    const osc = new OscillatorNode(c, { type: 'triangle', frequency: freq * mult })
    const g = new GainNode(c, { gain: 0 })
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level * share, t + 0.006)
    g.gain.exponentialRampToValueAtTime(0.001, t + length)
    osc.connect(g).connect(out)
    osc.start(t)
    osc.stop(t + length + 0.02)
  }
}

export function playSound(kind: SoundKind): void {
  if (typeof document !== 'undefined' && document.hidden) return
  const now = performance.now()
  if (now - lastPlayed < 45) return // dragging across the graph shouldn't rattle
  lastPlayed = now
  const v = audio()
  if (v) scheduleSound(v, kind, v.c.currentTime + 0.005)
}

/** Draws one sound starting at time t (exported for rendering offline). */
export function scheduleSound(v: Voice, kind: SoundKind, t: number): void {
  switch (kind) {
    case 'move':
      tock(v, t)
      break
    case 'capture':
      tock(v, t, { pitch: 150, bright: 2400, level: 0.65, length: 0.09 })
      tock(v, t + 0.028, { pitch: 210, bright: 3200, level: 0.3, length: 0.06 })
      break
    case 'castle':
      tock(v, t, { pitch: 200 })
      tock(v, t + 0.11, { pitch: 175, level: 0.45 })
      break
    case 'check':
      tock(v, t)
      chime(v, t + 0.015, 1318.5, 0.11, 0.32) // E6
      break
    case 'promote':
      tock(v, t)
      ;[783.99, 987.77, 1318.5].forEach((f, i) => chime(v, t + 0.03 + i * 0.065, f, 0.09, 0.2)) // G5 B5 E6
      break
  }
}
