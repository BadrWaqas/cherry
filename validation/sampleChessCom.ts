/**
 * Collects a rating-spread sample of Chess.com games that Chess.com has
 * reviewed (the API includes `accuracies` for those), for fitting Cherry's
 * "Chess.com-style estimate". No usernames are hard-coded: players are found
 * through Chess.com's public country and titled-player lists, then through
 * the opponents in their games, steering towards rating bands that still
 * need games.
 *
 *   npx tsx validation/sampleChessCom.ts [--per-band 60] [--max-players 1500] [--seed 1]
 *        [--out validation/cache/cc-sample.json] [--bands 2] [--exclude validation/cache/cc-sample.json]
 *
 * --bands limits sampling to some bands (0-based indices into BANDS, comma
 * separated). --exclude skips every player and game in another sample file,
 * so a fresh sample shares no players with it (for out-of-sample checks).
 *
 * Writes validation/cache/cc-sample.json (raw games; not committed).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { ChessComGame } from '../src/sources/chesscom'
import { USER_AGENT } from './userAgent'

const args = new Map<string, string>()
process.argv.slice(2).forEach((a, i, all) => a.startsWith('--') && args.set(a.slice(2), all[i + 1]))
const PER_BAND = Number(args.get('per-band') ?? 60)
const MAX_PLAYERS = Number(args.get('max-players') ?? 1500)
const PER_PLAYER = 3
const OUT = args.get('out') ?? 'validation/cache/cc-sample.json'
const ONLY_BANDS = args.get('bands')?.split(',').map(Number) ?? null
const EXCLUDE = args.get('exclude') ?? null

/** Rating bands, by the average rating of the two players. */
export const BANDS: [number, number][] = [
  [600, 900],
  [900, 1200],
  [1200, 1500],
  [1500, 1800],
  [1800, 2100],
  [2100, 2500],
]
// Countries to draw ordinary players from; spread across regions.
const COUNTRIES = ['IE', 'NZ', 'PT', 'NO', 'SG', 'CZ', 'CL', 'ZA', 'PH', 'GR']
// Titles whose holders mostly sit in the top band.
const TITLES = ['NM', 'CM', 'WFM', 'WCM']

// Seeded RNG so the same seed explores players in the same order.
let rngState = Number(args.get('seed') ?? 1) >>> 0 || 1
const rand = () => ((rngState = (rngState * 1664525 + 1013904223) >>> 0) / 2 ** 32)
const shuffle = <T>(xs: T[]) => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[xs[i], xs[j]] = [xs[j], xs[i]]
  }
  return xs
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function get<T>(url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } }).catch(() => null)
    if (res?.ok) return (await res.json()) as T
    if (res && [404, 410].includes(res.status)) return null
    await sleep(2000 * (attempt + 1)) // 429 or network trouble: back off
  }
  return null
}

const bandOf = (rating: number) => BANDS.findIndex(([lo, hi]) => rating >= lo && rating < hi)
const reviewed = (g: ChessComGame) =>
  g.accuracies != null &&
  g.rules === 'chess' &&
  (g.time_class === 'blitz' || g.time_class === 'rapid') &&
  !!g.pgn &&
  g.white.rating != null &&
  g.black.rating != null

async function main() {
  mkdirSync('validation/cache', { recursive: true })
  const games: ChessComGame[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : []
  const seenGames = new Set(games.map((g) => g.url))
  const counts = BANDS.map(() => 0)
  for (const g of games) {
    const b = bandOf((g.white.rating! + g.black.rating!) / 2)
    if (b >= 0) counts[b]++
  }

  const visited = new Set<string>()
  if (EXCLUDE) {
    for (const g of JSON.parse(readFileSync(EXCLUDE, 'utf8')) as ChessComGame[]) {
      seenGames.add(g.url)
      for (const m of g.pgn!.matchAll(/^\[(?:White|Black) "([^"]*)"\]/gm)) visited.add(m[1].toLowerCase())
    }
    console.log(`excluding ${visited.size} players from ${EXCLUDE}`)
  }
  if (ONLY_BANDS) BANDS.forEach((_, i) => !ONLY_BANDS.includes(i) && (counts[i] = PER_BAND))
  const byBand: string[][] = BANDS.map(() => [])
  const unknown: string[] = []
  const titled: string[] = []

  for (const c of COUNTRIES) {
    const list = await get<{ players: string[] }>(`https://api.chess.com/pub/country/${c}/players`)
    unknown.push(...shuffle(list?.players ?? []).slice(0, 200))
    await sleep(300)
  }
  for (const t of TITLES) {
    const list = await get<{ players: string[] }>(`https://api.chess.com/pub/titled/${t}`)
    titled.push(...shuffle(list?.players ?? []).slice(0, 150))
    await sleep(300)
  }
  shuffle(unknown)
  shuffle(titled)

  const neediest = () =>
    counts.map((n, i) => ({ i, need: PER_BAND - n })).filter((x) => x.need > 0).sort((a, b) => b.need - a.need)

  let players = 0
  while (players < MAX_PLAYERS && neediest().length > 0) {
    // Prefer an opponent already known to be in the neediest band; else explore.
    let user: string | undefined
    for (const { i } of neediest()) {
      while (byBand[i].length && !user) {
        const u = byBand[i].pop()!
        if (!visited.has(u)) user = u
      }
      if (user) break
    }
    if (!user) {
      const top = neediest()[0].i
      const pool = top === BANDS.length - 1 && titled.length ? titled : unknown.length ? unknown : titled
      if (!pool.length) break
      user = pool.pop()!
      if (visited.has(user)) continue
    }
    visited.add(user)
    players++

    const archives = await get<{ archives: string[] }>(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`)
    const months = archives?.archives?.slice(-2).reverse() ?? []
    let taken = 0
    for (const month of months) {
      if (taken >= PER_PLAYER) break
      const data = await get<{ games: ChessComGame[] }>(month)
      await sleep(250)
      for (const g of [...(data?.games ?? [])].reverse()) {
        // Remember opponents by band, so we can steer towards empty bands.
        for (const side of [g.white, g.black]) {
          if (side.rating == null || visited.has(side.username.toLowerCase())) continue
          const b = bandOf(side.rating)
          if (b >= 0 && byBand[b].length < 500) byBand[b].push(side.username.toLowerCase())
        }
        if (taken >= PER_PLAYER || !reviewed(g) || seenGames.has(g.url)) continue
        const b = bandOf((g.white.rating! + g.black.rating!) / 2)
        if (b < 0 || counts[b] >= PER_BAND) continue
        games.push({
          url: g.url,
          pgn: g.pgn,
          end_time: g.end_time,
          time_class: g.time_class,
          rules: g.rules,
          white: { username: '', rating: g.white.rating, result: g.white.result },
          black: { username: '', rating: g.black.rating, result: g.black.result },
          accuracies: g.accuracies,
        })
        seenGames.add(g.url)
        counts[b]++
        taken++
      }
    }
    await sleep(250)
    if (players % 25 === 0) {
      writeFileSync(OUT, JSON.stringify(games))
      console.log(`${players} players checked · games per band: ${BANDS.map(([lo, hi], i) => `${lo}-${hi}:${counts[i]}`).join(' ')}`)
    }
  }
  writeFileSync(OUT, JSON.stringify(games))
  console.log(`done: ${games.length} games from ${players} players · ${BANDS.map(([lo, hi], i) => `${lo}-${hi}:${counts[i]}`).join(' ')}`)
}

await main()
