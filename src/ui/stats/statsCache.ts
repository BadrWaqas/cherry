import type { StatsGame } from '../../core/stats/aggregate'
import type { Settings } from '../settings'

/**
 * My stats keeps a small summary of each game (its StatsGame) next to the
 * saved evals, so coming back doesn't mean re-labelling every game: that
 * takes about a third of a second per game on a laptop, and longer on a phone.
 *
 * Bump STATS_VERSION whenever the stats from the same evals change (phases,
 * patterns, clock reading), so old summaries are rebuilt.
 */
export const STATS_VERSION = 1

export interface StatsRecord {
  key: string
  /** Null: the game is left out (too short, unfinished, custom start). */
  stats: StatsGame | null
  quality: 'full' | 'quick'
  settings: Settings
  /** Where the evals are saved (reviewCache key), for practice. */
  evalsKey: string
  /** Saved-review keys that would be better than a quick pass, checked on each visit. */
  upgradeKeys: string[]
  savedAt: number
}

export function statsRecordKey(username: string, gameId: string): string {
  return `s${STATS_VERSION}|${username.trim().toLowerCase()}|${gameId}`
}

interface RecordStore {
  get(key: string): Promise<StatsRecord | null>
  put(record: StatsRecord): Promise<void>
  clear(): Promise<void>
}

const MAX_RECORDS = 1000
let shared: RecordStore | null = null

export function recordStore(): RecordStore {
  shared ??= typeof indexedDB === 'undefined' ? memoryRecords() : idbRecords()
  return shared
}

function memoryRecords(): RecordStore {
  const map = new Map<string, StatsRecord>()
  return {
    get: async (key) => map.get(key) ?? null,
    put: async (r) => {
      map.delete(r.key)
      map.set(r.key, r)
      while (map.size > MAX_RECORDS) map.delete(map.keys().next().value!)
    },
    clear: async () => map.clear(),
  }
}

function idbRecords(): RecordStore {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('cherry-stats', 1)
      req.onupgradeneeded = () => req.result.createObjectStore('records', { keyPath: 'key' }).createIndex('savedAt', 'savedAt')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        db = null
        reject(req.error)
      }
    }))
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const t = (await open()).transaction('records', mode)
    const req = fn(t.objectStore('records'))
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve(req ? req.result : undefined)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  }
  return {
    get: async (key) => {
      try {
        return ((await tx<StatsRecord | undefined>('readonly', (s) => s.get(key))) as StatsRecord | undefined) ?? null
      } catch {
        return null
      }
    },
    put: async (r) => {
      try {
        await tx('readwrite', (s) => {
          s.put(r)
          const count = s.count()
          count.onsuccess = () => {
            let extra = count.result - MAX_RECORDS
            if (extra <= 0) return
            const cursor = s.index('savedAt').openCursor()
            cursor.onsuccess = () => {
              const c = cursor.result
              if (!c || extra-- <= 0) return
              c.delete()
              c.continue()
            }
          }
        })
      } catch {
        /* storage full or unavailable: the game is just analysed again next time */
      }
    },
    clear: async () => {
      await tx('readwrite', (s) => s.clear())
    },
  }
}
