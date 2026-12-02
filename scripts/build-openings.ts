/**
 * Builds src/data/openings.json from the Lichess chess-openings dataset
 * (https://github.com/lichess-org/chess-openings, CC0-1.0).
 *
 *   npm run openings
 *
 * Output:
 *   - names: [epd, eco, name] for every named position (the end of each line)
 *   - book:  every position that appears along any named line (EPD), which is
 *            what Cherry treats as "in the opening book"
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Chess } from 'chess.js'
import { fenToEpd } from '../src/core/chess/notation'

const BASE = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/'
const FILES = ['a.tsv', 'b.tsv', 'c.tsv', 'd.tsv', 'e.tsv']

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outFile = join(root, 'src', 'data', 'openings.json')

const names = new Map<string, [string, string]>()
const book = new Set<string>()
let lines = 0

for (const file of FILES) {
  const res = await fetch(BASE + file)
  if (!res.ok) throw new Error(`Failed to download ${file}: ${res.status}`)
  const rows = (await res.text()).trim().split('\n').slice(1)
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t')
    const board = new Chess()
    board.loadPgn(pgn)
    const replay = new Chess()
    for (const m of board.history({ verbose: true })) {
      replay.move(m.san)
      book.add(fenToEpd(replay.fen()))
    }
    // Several lines can reach the same position; keep the first (most general) name.
    const epd = fenToEpd(replay.fen())
    if (!names.has(epd)) names.set(epd, [eco, name])
    lines++
  }
}

const data = {
  source: 'lichess-org/chess-openings (CC0-1.0)',
  generated: new Date().toISOString().slice(0, 10),
  names: [...names.entries()].map(([epd, [eco, name]]) => [epd, eco, name]),
  book: [...book].sort(),
}
mkdirSync(dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify(data))
console.log(`openings: ${lines} lines → ${names.size} named positions, ${book.size} book positions`)
