import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAlbum } from '../context/album-context.ts'
import { messageFromError } from '../lib/api.ts'
import { packsLeft } from '../lib/game.ts'

export function Shell({ children }: { children: ReactNode }) {
  const { player, switchPlayer } = useAlbum()
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function onSwitch() {
    setPending(true)
    setError(null)
    try {
      await switchPlayer()
    } catch (caught) {
      setError(messageFromError(caught))
      setPending(false)
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="wordmark">
          Star Album
        </Link>
        <p className="stats">
          <span>{player.display_name}</span>
          <span>{player.stardust} dust</span>
          <span>{packsLeft(player)} packs left</span>
        </p>
        <div className="top-actions">
          <Link className="button secondary" to="/shop">
            Shop
          </Link>
          <Link className="button secondary" to="/trivia">
            Trivia
          </Link>
          <Link className="button secondary" to="/work">
            Work
          </Link>
          <Link className="button secondary" to="/quests">
            Quests
          </Link>
          <Link className="button secondary" to="/admin">
            Catalog
          </Link>
          <button className="button secondary" type="button" onClick={() => void onSwitch()} disabled={pending}>
            Switch player
          </button>
        </div>
      </header>
      {error ? <p className="banner">{error}</p> : null}
      <main>{children}</main>
    </div>
  )
}
