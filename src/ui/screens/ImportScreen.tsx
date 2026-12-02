import { useState } from 'react'
import { fetchChessComGames } from '../../sources/chesscom'
import { fetchLichessGames } from '../../sources/lichess'
import { summariesFromPgn } from '../../sources/pgnInput'
import type { GameSummary } from '../../sources/types'
import { GameList } from '../components/GameList'
import { SettingsPanel } from '../components/SettingsPanel'
import type { Settings } from '../settings'

type Tab = 'pgn' | 'chesscom' | 'lichess'

interface Props {
  settings: Settings
  onSettings: (s: Settings) => void
  onPick: (game: GameSummary, username?: string) => void
  error?: string | null
}

export function ImportScreen({ settings, onSettings, onPick, error }: Props) {
  const [tab, setTab] = useState<Tab>('pgn')
  const [pgn, setPgn] = useState('')
  const [username, setUsername] = useState('')
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const switchTab = (t: Tab) => {
    setTab(t)
    setGames(null)
    setMessage(null)
  }

  const loadPgn = () => {
    setMessage(null)
    try {
      const list = summariesFromPgn(pgn)
      if (list.length === 1 && list[0].supported) onPick(list[0])
      else setGames(list)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }

  const loadAccount = async () => {
    setBusy(true)
    setMessage(null)
    setGames(null)
    try {
      const fetcher = tab === 'chesscom' ? fetchChessComGames : fetchLichessGames
      setGames(await fetcher(username, 25))
    } catch (err) {
      setMessage((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="import">
      <h1 className="app-title">Cherry</h1>
      <p className="muted">Free chess game review. Stockfish runs in your browser, so nothing is uploaded.</p>

      <div className="tabs" role="tablist">
        {(
          [
            ['pgn', 'Paste PGN'],
            ['chesscom', 'Chess.com'],
            ['lichess', 'Lichess'],
          ] as const
        ).map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? 'is-active' : ''}`} onClick={() => switchTab(t)}>
            {label}
          </button>
        ))}
      </div>

      <section className="import__panel" role="tabpanel">
        {tab === 'pgn' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              loadPgn()
            }}
          >
            <label className="visually-hidden" htmlFor="pgn">
              PGN
            </label>
            <textarea
              id="pgn"
              className="import__pgn"
              rows={10}
              placeholder={'[Event "..."]\n\n1. e4 e5 2. Nf3 ...'}
              value={pgn}
              onChange={(e) => setPgn(e.target.value)}
            />
            <button className="primary" type="submit" disabled={!pgn.trim()}>
              Review game
            </button>
          </form>
        ) : (
          <form
            className="import__account"
            onSubmit={(e) => {
              e.preventDefault()
              void loadAccount()
            }}
          >
            <label>
              {tab === 'chesscom' ? 'Chess.com' : 'Lichess'} username{' '}
              <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
            <button className="primary" type="submit" disabled={busy || !username.trim()}>
              {busy ? 'Loading…' : 'Find games'}
            </button>
          </form>
        )}

        {(message || error) && <p className="error">{message ?? error}</p>}
        {games && <GameList games={games} onPick={(g) => onPick(g, tab === 'pgn' ? undefined : username)} username={username} />}
      </section>

      <SettingsPanel settings={settings} onChange={onSettings} />
    </main>
  )
}
