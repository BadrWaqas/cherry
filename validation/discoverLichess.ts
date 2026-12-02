/**
 * Finds public Lichess games that Lichess itself has analysed (so they carry
 * Lichess's per-move evals, judgments and accuracy), across rating levels.
 * Players are sampled from rating-capped arena tournaments plus one titled
 * player. Saves raw games to validation/cache/lichess-games.json.
 *
 *   npx tsx validation/discoverLichess.ts [--club 14] [--titled 4] [--out validation/cache/lichess-games.json]
 *
 * The default 18-game set is the one in REPORT.md; a larger set (e.g.
 * --club 100 --titled 10 --out validation/cache/lichess-games-large.json)
 * gives tighter noise margins when comparing engine settings.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { fetchLichessRaw, type LichessGame } from '../src/sources/lichess'
import { USER_AGENT } from './userAgent'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const argv = process.argv.slice(2)
const arg = (name: string, fallback: string) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback)
const CLUB = Number(arg('club', '14'))
const TITLED = Number(arg('titled', '4'))
const OUT = arg('out', 'validation/cache/lichess-games.json')

async function getJsonLines(url: string): Promise<unknown[]> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/x-ndjson' } })
  if (!res.ok) throw new Error(`${url}: ${res.status}`)
  return (await res.text())
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
}

const isGood = (g: LichessGame) =>
  g.variant === 'standard' &&
  (g.analysis?.length ?? 0) >= 40 &&
  g.players.white.analysis?.accuracy != null &&
  g.players.black.analysis?.accuracy != null &&
  ['mate', 'resign', 'outoftime', 'draw', 'stalemate'].includes(g.status) &&
  g.speed !== 'bullet' &&
  g.speed !== 'ultraBullet'

async function main() {
  const tournaments = (await (
    await fetch('https://lichess.org/api/tournament', { headers: { 'User-Agent': USER_AGENT } })
  ).json()) as { finished: { id: string; fullName: string }[] }
  const capped = tournaments.finished.filter((t) => /≤(1300|1500|1700)/.test(t.fullName) && !/bullet/i.test(t.fullName))

  const players = new Set<string>()
  // About 2 players per wanted game (not every player has an analysed game).
  const perArena = 25
  for (const t of capped.slice(0, Math.max(6, Math.ceil((CLUB * 2) / perArena)))) {
    const rows = (await getJsonLines(`https://lichess.org/api/tournament/${t.id}/results?nb=${perArena}`)) as { username: string }[]
    rows.forEach((r) => players.add(r.username))
    await sleep(1000)
  }
  console.log(`sampling ${players.size} players from ${capped.length} capped arenas`)

  const games: LichessGame[] = []
  const seen = new Set<string>()
  for (const user of [...players]) {
    if (games.length >= CLUB) break
    try {
      const list = await fetchLichessRaw(user, { max: 3, analysed: true, withAnalysis: true, perfType: 'blitz,rapid,classical' }, { userAgent: USER_AGENT })
      const g = list.find((x) => isGood(x) && !seen.has(x.id))
      if (g) {
        games.push(g)
        seen.add(g.id)
        console.log(`  ${g.id} ${g.players.white.rating}-${g.players.black.rating} ${g.speed}`)
      }
    } catch (err) {
      console.log(`  skip ${user}: ${(err as Error).message}`)
    }
    await sleep(1200)
  }

  // A few high-level games for contrast.
  const strong = await fetchLichessRaw('EricRosen', { max: Math.max(10, TITLED * 3), analysed: true, withAnalysis: true, perfType: 'blitz,rapid' }, { userAgent: USER_AGENT })
  for (const g of strong.filter(isGood).slice(0, TITLED)) {
    games.push(g)
    console.log(`  ${g.id} ${g.players.white.rating}-${g.players.black.rating} ${g.speed} (titled)`)
  }

  mkdirSync('validation/cache', { recursive: true })
  writeFileSync(OUT, JSON.stringify(games, null, 1))
  console.log(`saved ${games.length} games`)
}

await main()
