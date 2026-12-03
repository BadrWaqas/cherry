import { useState } from 'react'
import { fetchChessComGames } from '../../sources/chesscom'
import { fetchLichessGames } from '../../sources/lichess'
import { summariesFromPgn } from '../../sources/pgnInput'
import type { GameSummary } from '../../sources/types'
import { GameList } from '../components/GameList'
import { ChartIcon, NextIcon } from '../components/Icons'
import { CherryMark, Wordmark } from '../components/Logo'
import { SettingsPanel } from '../components/SettingsPanel'
import { TabPanel, Tabs } from '../components/Tabs'
import type { Settings } from '../settings'

type Tab = 'pgn' | 'chesscom' | 'lichess'

const TABS = [
  ['pgn', 'Paste PGN'],
  ['chesscom', 'Chess.com'],
  ['lichess', 'Lichess'],
] as const

interface Props {
  settings: Settings
  onSettings: (s: Settings) => void
  onPick: (game: GameSummary, username?: string) => void
  /** Opens My stats, with the account typed here (if any). */
  onStats: (prefill: { source: 'chesscom' | 'lichess'; username: string } | null) => void
  error?: string | null
}

export function ImportScreen({ settings, onSettings, onPick, onStats, error }: Props) {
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

  const site = tab === 'chesscom' ? 'Chess.com' : 'Lichess'

  return (
    <main className="home">
      <header className="home__hero">
        <CherryMark size={76} className="home__mark" />
        <h1 className="home__title">
          <Wordmark height={58} />
          <span className="visually-hidden">Cherry</span>
        </h1>
        <p className="home__tagline">Free chess game review. Stockfish runs in your browser, so nothing is uploaded.</p>
      </header>

      <section className="card home__card" aria-label="Choose a game">
        <Tabs tabs={TABS} value={tab} onChange={switchTab} label="Where the game comes from" idBase="import" className="home__tabs" />

        <TabPanel idBase="import" value={tab} className="home__panel">
          {tab === 'pgn' ? (
            <form
              className="home__form"
              onSubmit={(e) => {
                e.preventDefault()
                loadPgn()
              }}
            >
              <label className="home__label" htmlFor="pgn">
                Paste a game in PGN format
              </label>
              <textarea
                id="pgn"
                className="home__pgn"
                rows={8}
                placeholder={'[Event "..."]\n\n1. e4 e5 2. Nf3 ...'}
                value={pgn}
                onChange={(e) => setPgn(e.target.value)}
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
              <button className="primary home__submit" type="submit" disabled={!pgn.trim()}>
                Review game
              </button>
            </form>
          ) : (
            <form
              className="home__form home__form--account"
              onSubmit={(e) => {
                e.preventDefault()
                void loadAccount()
              }}
            >
              <label className="home__label" htmlFor="username">
                {site} username
              </label>
              <div className="home__account-row">
                <input
                  id="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  placeholder="Your username"
                />
                <button className="primary" type="submit" disabled={busy || !username.trim()}>
                  {busy ? 'Loading…' : 'Find games'}
                </button>
              </div>
            </form>
          )}

          {(message || error) && (
            <p className="error home__error" role="alert">
              {message ?? error}
            </p>
          )}
          {games && <GameList games={games} onPick={(g) => onPick(g, tab === 'pgn' ? undefined : username)} username={username} />}
        </TabPanel>
      </section>

      <button
        className="card home__stats"
        onClick={() => onStats(tab !== 'pgn' && username.trim() ? { source: tab, username: username.trim() } : null)}
      >
        <span className="home__stats-icon" aria-hidden="true">
          <ChartIcon />
        </span>
        <span className="home__stats-text">
          <b>My stats</b>
          <span className="muted">Accuracy, openings and common mistakes across your recent games, and practice for them.</span>
        </span>
        <NextIcon />
      </button>

      <SettingsPanel settings={settings} onChange={onSettings} />

      <footer className="home__footer muted">
        Free and open source ·{' '}
        <a href="https://github.com/BadrWaqas/cherry" rel="noopener">
          Source on GitHub
        </a>
      </footer>
    </main>
  )
}
