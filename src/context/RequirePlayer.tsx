import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, useNavigate } from 'react-router-dom'
import { fetchAlbum, messageFromError, signOut, type AdminStatus } from '../lib/api.ts'
import { buildGroups } from '../lib/game.ts'
import type { Card, OwnedCard, Player } from '../types.ts'
import { AlbumContext } from './album-context.ts'
import { Shell } from '../components/Shell.tsx'

function toOwnedMap(rows: OwnedCard[]): Map<string, number> {
  return new Map(rows.map((row) => [row.card_id, row.count]))
}

export function RequirePlayer() {
  const navigate = useNavigate()
  const [player, setPlayer] = useState<Player | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  const [owned, setOwned] = useState<Map<string, number>>(new Map())
  const [admin, setAdmin] = useState<AdminStatus>({
    isAdmin: false,
    hasAdmin: false,
    ready: false,
    requestsReady: false,
    requestStatus: null,
    pendingCount: 0,
  })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const applyAlbum = useCallback((next: { player: Player; cards: Card[]; owned: OwnedCard[]; admin: AdminStatus }) => {
    setPlayer(next.player)
    setCards(next.cards)
    setOwned(toOwnedMap(next.owned))
    setAdmin(next.admin)
  }, [])

  const load = useCallback(async () => {
    try {
      applyAlbum(await fetchAlbum())
      setLoadError(null)
    } catch (error) {
      const message = messageFromError(error)
      if (message === 'Sign in to open your album') {
        setPlayer(null)
        return
      }
      setLoadError(message)
    } finally {
      setLoading(false)
    }
  }, [applyAlbum])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const next = await fetchAlbum()
        if (!cancelled) applyAlbum(next)
      } catch (error) {
        if (cancelled) return
        const message = messageFromError(error)
        if (message === 'Sign in to open your album') {
          setPlayer(null)
          return
        }
        setLoadError(message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [applyAlbum])

  const refresh = useCallback(async () => {
    applyAlbum(await fetchAlbum())
  }, [applyAlbum])

  const switchPlayer = useCallback(async () => {
    await signOut()
    setPlayer(null)
    navigate('/join', { replace: true })
  }, [navigate])

  const groups = useMemo(() => buildGroups(cards, owned), [cards, owned])

  if (loading) {
    return <p className="status">Opening the binder…</p>
  }

  if (loadError) {
    return (
      <div className="gate">
        <p className="banner">{loadError}</p>
        <button
          className="button"
          type="button"
          onClick={() => {
            setLoading(true)
            setLoadError(null)
            void load()
          }}
        >
          Try again
        </button>
      </div>
    )
  }

  if (!player) return <Navigate to="/join" replace />

  return (
    <AlbumContext.Provider value={{ player, cards, owned, groups, admin, refresh, switchPlayer }}>
      <Shell>
        <Outlet />
      </Shell>
    </AlbumContext.Provider>
  )
}
