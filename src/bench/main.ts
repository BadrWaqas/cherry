/**
 * Speed test page (bench.html): not linked from the app. Runs the old
 * analysis (the old engine count, no quick pass, two lines per position) and
 * the new one (quick pass, then one line + targeted second-best with the new
 * engine count and idle engines covering slow ones) on the same games, so a
 * real phone can report before/after numbers. `?run=quick|full` starts it
 * automatically; the text result is also left in `window.__benchResult`.
 */
import { parseGame } from '../core/chess/pgn'
import type { ParsedGame } from '../core/types'
import { analyzeGame, QUICK_DEPTH, type PositionEval } from '../engine/analyzeGame'
import { chooseEngine, createEnginePool, isMobileDevice, prepareEngine } from '../engine/browserEngine'
import type { Engine } from '../engine/types'
import { BENCH_GAMES } from './games'

const DEPTH = 16
const cores = navigator.hardwareConcurrency || 2
const mobile = isMobileDevice()
/** What Cherry ran before the speed work: up to 6 engines, no quick pass, two lines per position. */
const OLD_ENGINES = Math.max(1, Math.min(cores - 1, 6))
const NEW_ENGINES = chooseEngine('lite').workers

interface Config {
  label: string
  engines: number
  method: 'old' | 'new'
}

function configs(full: boolean): Config[] {
  const extra = (full ? [4, 5, 6] : [6]).filter((n) => n !== NEW_ENGINES && n <= Math.max(cores, 2))
  return [
    { label: `before (${OLD_ENGINES} engines)`, engines: OLD_ENGINES, method: 'old' },
    { label: `after  (${NEW_ENGINES} engines)`, engines: NEW_ENGINES, method: 'new' },
    ...extra.map((n): Config => ({ label: `after  (${n} engines)`, engines: n, method: 'new' })),
  ]
}

const $ = (id: string) => document.getElementById(id)!
const out = $('out')
const status = $('status')
const lines: string[] = []
const log = (line: string) => {
  lines.push(line)
  out.textContent = lines.join('\n')
}
const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`

let hidden = false
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hidden = true
})

async function startPool(n: number, url: string): Promise<{ engines: Engine[]; ms: number }> {
  const t0 = performance.now()
  const engines = createEnginePool({ ...chooseEngine('lite'), workers: n }, url)
  await Promise.all(engines.map((e) => e.init()))
  return { engines, ms: performance.now() - t0 }
}

const fingerprint = (evals: PositionEval[]) => JSON.stringify(evals.map((e) => [e.score, e.bestMove, e.lines.map((l) => l.score)]))

async function runConfig(game: ParsedGame, c: Config, url: string) {
  const { engines, ms: startup } = await startPool(c.engines, url)
  try {
    const t0 = performance.now()
    if (c.method === 'old') {
      const evals = await analyzeGame(game, engines, { depth: DEPTH, secondLine: 'multipv' })
      return { startup, quick: null, final: performance.now() - t0, evals }
    }
    await analyzeGame(game, engines, { depth: QUICK_DEPTH, secondLine: 'none' })
    const quick = performance.now() - t0
    const evals = await analyzeGame(game, engines, { depth: DEPTH, secondLine: 'targeted', hedge: true })
    return { startup, quick, final: performance.now() - t0, evals }
  } finally {
    engines.forEach((e) => e.dispose())
  }
}

async function run(full: boolean) {
  for (const b of document.querySelectorAll('button')) b.disabled = true
  lines.length = 0
  hidden = false
  let wakeLock: { release(): Promise<void> } | null = null
  try {
    wakeLock = await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null
  } catch {
    /* not allowed: the user keeps the screen on */
  }
  const started = Date.now()
  log(`Cherry speed test (${full ? 'full' : 'short'}) · ${new Date().toISOString().slice(0, 16)}`)
  log(`Device: ${navigator.userAgent}`)
  log(`${cores} cores reported · phone: ${mobile ? 'yes' : 'no'} · engines: before ${OLD_ENGINES}, now ${NEW_ENGINES}`)
  log(`Depth ${DEPTH}; quick pass depth ${QUICK_DEPTH}. Times include starting the engines.`)
  try {
    const url = await prepareEngine(chooseEngine('lite'), () => {})
    const games = (full ? BENCH_GAMES : BENCH_GAMES.slice(0, 1)).map((g) => ({ ...g, game: parseGame(g.pgn) }))
    const totals = new Map<string, { quick: number; final: number }>()
    let sameResults = true
    for (const [gi, g] of games.entries()) {
      log('')
      log(`Game ${gi + 1}: ${g.url} (${g.game.moves.length} plies)`)
      let reference: string | null = null
      for (const c of configs(full)) {
        status.textContent = `Game ${gi + 1} of ${games.length}: ${c.label.trim()}…`
        const r = await runConfig(g.game, c, url)
        const quickAt = r.quick == null ? null : r.startup + r.quick
        const finalAt = r.startup + r.final
        log(
          `  ${c.label.padEnd(26)} start ${s(r.startup)}` +
            (quickAt == null ? '' : ` · quick review ${s(quickAt)}`) +
            ` · final ${s(finalAt)}`,
        )
        const t = totals.get(c.label) ?? { quick: 0, final: 0 }
        totals.set(c.label, { quick: t.quick + (quickAt ?? finalAt), final: t.final + finalAt })
        // The search method changed, so only the "after" runs must agree with each other.
        if (c.method === 'new') {
          const fp = fingerprint(r.evals)
          if (reference == null) reference = fp
          else if (fp !== reference) sameResults = false
        }
      }
    }
    log('')
    log(`Totals over ${games.length} game(s):`)
    for (const [label, t] of totals) log(`  ${label.padEnd(26)} first view ${s(t.quick)} · final ${s(t.final)}`)
    log(`Same final results whatever the engine count: ${sameResults ? 'yes' : 'NO'}`)
    log(`Page hidden during the test: ${hidden ? 'YES (times are not reliable, please run it again)' : 'no'}`)
    log(`Took ${Math.round((Date.now() - started) / 1000)} s in all.`)
    status.textContent = 'Done. Tap “Copy results” and send them over.'
  } catch (err) {
    log(`Failed: ${(err as Error).message}`)
    status.textContent = 'The test failed.'
  } finally {
    await wakeLock?.release().catch(() => {})
    for (const b of document.querySelectorAll('button')) b.disabled = false
    ;(window as Window & { __benchResult?: string }).__benchResult = lines.join('\n')
  }
}

$('quick').addEventListener('click', () => void run(false))
$('full').addEventListener('click', () => void run(true))
$('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(lines.join('\n'))
    status.textContent = 'Copied.'
  } catch {
    status.textContent = 'Couldn’t copy: select the text above and copy it by hand.'
  }
})

const auto = new URLSearchParams(location.search).get('run')
if (auto === 'quick' || auto === 'full') void run(auto === 'full')
