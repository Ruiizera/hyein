import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { findPlayer, messageFromError, startAlbum } from '../lib/api.ts'

export function JoinPage() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const player = await findPlayer()
        if (cancelled) return
        if (player) {
          navigate('/', { replace: true })
          return
        }
      } catch (caught) {
        if (!cancelled) setError(messageFromError(caught))
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [navigate])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      await startAlbum(name)
      navigate('/', { replace: true })
    } catch (caught) {
      setError(messageFromError(caught))
      setPending(false)
    }
  }

  if (!ready) return <p className="status">Opening the binder…</p>

  return (
    <div className="gate">
      <p className="eyebrow">Star Album</p>
      <h1>Start your album.</h1>
      <p className="lede">
        Pick a name for this browser. Three packs a day. Finish a group’s 1★–4★ cards to claim the 5★ legendary.
      </p>
      <form className="join-form" onSubmit={(event) => void onSubmit(event)}>
        <label htmlFor="player-name">Your name</label>
        <input
          id="player-name"
          name="player-name"
          autoComplete="nickname"
          maxLength={24}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        {error ? <p className="banner">{error}</p> : null}
        <button className="button" type="submit" disabled={pending || name.trim().length === 0}>
          {pending ? 'Saving…' : 'Start album'}
        </button>
      </form>
      <p className="quiet">Switching player later starts a separate album on this device.</p>
    </div>
  )
}
