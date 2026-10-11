import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { findPlayer, messageFromError, signInAlbum, signUpAlbum } from '../lib/api.ts'

export function JoinPage() {
  const navigate = useNavigate()
  const [mode, setMode] = useState<'signup' | 'signin'>('signup')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const creating = mode === 'signup'
  const canSubmit = email.trim().length > 0 && password.length >= 6 && (!creating || name.trim().length > 0)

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
      if (creating) await signUpAlbum(email, password, name)
      else await signInAlbum(email, password)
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
      <h1>{creating ? 'Start your album.' : 'Open your album.'}</h1>
      <p className="lede">
        {creating
          ? 'Create an account with email and password. Three packs a day. Finish a group’s 1★–4★ cards, then spend that set to claim the 5★ legendary.'
          : 'Sign in with the email and password for this album.'}
      </p>
      <form className="join-form" onSubmit={(event) => void onSubmit(event)}>
        {creating ? (
          <>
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
          </>
        ) : null}
        <label htmlFor="player-email">Email</label>
        <input
          id="player-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          required
        />
        <label htmlFor="player-password">Password</label>
        <input
          id="player-password"
          name="password"
          type="password"
          autoComplete={creating ? 'new-password' : 'current-password'}
          minLength={6}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {error ? <p className="banner">{error}</p> : null}
        <button className="button" type="submit" disabled={pending || !canSubmit}>
          {pending ? 'Saving…' : creating ? 'Start album' : 'Sign in'}
        </button>
        <button
          className="button secondary"
          type="button"
          onClick={() => {
            setMode(creating ? 'signin' : 'signup')
            setError(null)
          }}
        >
          {creating ? 'I already have an album' : 'Create a new album'}
        </button>
      </form>
      <p className="quiet">The same email and password open this album on another device.</p>
    </div>
  )
}
