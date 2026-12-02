/**
 * Downloads a player's recent Chess.com monthly archives into validation/cache
 * so `npm run validate` can compare Cherry with Chess.com's accuracy.
 *
 *   npx tsx validation/fetchChessCom.ts <username> [months=3]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { USER_AGENT } from './userAgent'

const user = process.argv[2]?.toLowerCase()
const months = Number(process.argv[3] ?? 3)
if (!user) {
  console.error('usage: npx tsx validation/fetchChessCom.ts <username> [months]')
  process.exit(1)
}

const get = async (url: string) => {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

mkdirSync('validation/cache', { recursive: true })
const { archives } = (await get(`https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`)) as { archives: string[] }
for (const url of archives.slice(-months)) {
  const [year, month] = url.split('/').slice(-2)
  const data = (await get(url)) as { games: { accuracies?: unknown }[] }
  writeFileSync(`validation/cache/cc-${year}-${month}.json`, JSON.stringify(data))
  console.log(`${year}-${month}: ${data.games.length} games, ${data.games.filter((g) => g.accuracies).length} with Chess.com accuracy`)
}
