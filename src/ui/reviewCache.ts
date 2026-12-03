import type { PositionEvalInput } from '../core/review/buildReview'
import type { ParsedGame } from '../core/types'
import { QUICK_DEPTH } from '../engine/analyzeGame'
import type { Settings } from './settings'

/**
 * Finished analyses are saved in the browser (IndexedDB), so reopening a game
 * is instant. Only the engine evaluations are stored; the review itself is
 * rebuilt from them, so classifier fixes still apply to saved games.
 *
 * Bump ANALYSIS_VERSION whenever the engine output for the same settings
 * changes (engine build, search method), so old saves are ignored.
 */
// 2: the final pass switched from two lines (MultiPV 2) to one line + targeted second-best.
export const ANALYSIS_VERSION = 2

const DB_NAME = 'cherry'
const STORE = 'evals'
/** Oldest saves beyond this many are deleted (My stats saves up to 100 quick passes at a time). */
export const MAX_SAVED = 600

/**
 * Which analysis is saved: the finished review ('final', at the chosen
 * depth) or the quick first pass (depth 12, one line). My stats saves quick
 * passes, and a review reuses them as its quick pass: the results are the same
 * as searching again, since every search starts from a clean hash.
 */
export type SavedPass = 'final' | 'quick'

export function reviewCacheKey(game: ParsedGame, settings: Settings, pass: SavedPass = 'final'): string {
  const engine = pass === 'quick' ? ['quick', settings.strength, `d${QUICK_DEPTH}`] : [settings.strength, `d${settings.depth}`]
  return [`v${ANALYSIS_VERSION}`, ...engine, game.startFen, game.moves.map((m) => m.uci).join(' ')].join('|')
}

export interface EvalStore {
  get(key: string): Promise<PositionEvalInput[] | null>
  put(key: string, evals: PositionEvalInput[]): Promise<void>
  clear(): Promise<void>
}

interface Saved {
  key: string
  evals: PositionEvalInput[]
  savedAt: number
}

/** Saved evals for this game, or null (also null if they don't fit the game). */
export async function loadSavedEvals(store: EvalStore, game: ParsedGame, settings: Settings, pass: SavedPass = 'final'): Promise<PositionEvalInput[] | null> {
  try {
    const evals = await store.get(reviewCacheKey(game, settings, pass))
    return evals && evals.length === game.positions.length ? evals : null
  } catch {
    return null // storage trouble just means analysing again
  }
}

export async function saveEvals(store: EvalStore, game: ParsedGame, settings: Settings, evals: PositionEvalInput[], pass: SavedPass = 'final'): Promise<void> {
  try {
    await store.put(reviewCacheKey(game, settings, pass), evals)
  } catch {
    /* storage full or unavailable: nothing to do */
  }
}

/** In-memory store (tests, and browsers without IndexedDB). */
export function memoryStore(max = MAX_SAVED): EvalStore {
  const map = new Map<string, PositionEvalInput[]>()
  return {
    get: async (key) => map.get(key) ?? null,
    put: async (key, evals) => {
      map.delete(key)
      map.set(key, evals)
      while (map.size > max) map.delete(map.keys().next().value!)
    },
    clear: async () => map.clear(),
  }
}

let shared: EvalStore | null = null

/** The browser's store (IndexedDB), or an in-memory one if IndexedDB isn't available. */
export function browserStore(): EvalStore {
  shared ??= typeof indexedDB === 'undefined' ? memoryStore() : indexedDbStore()
  return shared
}

function indexedDbStore(): EvalStore {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const store = req.result.createObjectStore(STORE, { keyPath: 'key' })
        store.createIndex('savedAt', 'savedAt')
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        db = null
        reject(req.error)
      }
    }))
  const tx = async <T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => {
    const t = (await open()).transaction(STORE, mode)
    const req = fn(t.objectStore(STORE))
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve(req ? req.result : undefined)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  }
  return {
    get: async (key) => ((await tx<Saved | undefined>('readonly', (s) => s.get(key))) as Saved | undefined)?.evals ?? null,
    put: async (key, evals) => {
      const saved: Saved = { key, evals, savedAt: Date.now() }
      await tx('readwrite', (s) => {
        s.put(saved)
        // Drop the oldest saves beyond MAX_SAVED.
        const countReq = s.count()
        countReq.onsuccess = () => {
          let extra = countReq.result - MAX_SAVED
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
    },
    clear: async () => {
      await tx('readwrite', (s) => s.clear())
    },
  }
}
