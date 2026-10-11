import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { findPlayer, messageFromError, requestPasswordReset, signInAlbum, signUpAlbum } from '../lib/api.ts'

type JoinMode = 'signup' | 'signin' | 'forgot'

export function JoinPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [mode, setMode] = useState<JoinMode>(searchParams.get('reset') === '1' ? 'forgot' : 'signup')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const creating = mode === 'signup'
  const forgot = mode === 'forgot'
  const canSubmit = forgot
    ? email.trim().length > 0
    : email.trim().length > 0 && password.length >= 6 && (!creating || name.trim().length > 0)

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

  function switchMode(next: JoinMode) {
    setMode(next)
    setError(null)
    setSent(false)
    setPending(false)
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      if (forgot) {
        await requestPasswordReset(email)
        setSent(true)
        setPending(false)
        return
      }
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
      <h1>{forgot ? 'Reset your password.' : creating ? 'Start your album.' : 'Open your album.'}</h1>
      <p className="lede">
        {forgot
          ? 'Enter the email for this album. We will send a link to choose a new password.'
          : creating
            ? 'Create an account with email and password. Three packs a day. Finish a group’s 1★–4★ cards, then spend that set to choose a 5★ legendary.'
            : 'Sign in with the email and password for this album.'}
      </p>
      {sent ? (
        <div className="join-form">
          <p className="notice">If that address has an album, a reset link is on its way. Open it in this browser.</p>
          <button className="button secondary" type="button" onClick={() => switchMode('signin')}>
            Back to sign in
          </button>
        </div>
      ) : (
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
          {forgot ? null : (
            <>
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
            </>
          )}
          {!creating && !forgot ? (
            <button className="text-button" type="button" onClick={() => switchMode('forgot')}>
              Forgot password?
            </button>
          ) : null}
          {error ? <p className="banner">{error}</p> : null}
          <button className="button" type="submit" disabled={pending || !canSubmit}>
            {pending ? 'Saving…' : forgot ? 'Send reset link' : creating ? 'Start album' : 'Sign in'}
          </button>
          <button
            className="button secondary"
            type="button"
            onClick={() => switchMode(mode === 'signin' ? 'signup' : 'signin')}
          >
            {forgot ? 'Back to sign in' : creating ? 'I already have an album' : 'Create a new album'}
          </button>
        </form>
      )}
      {forgot ? null : <p className="quiet">The same email and password open this album on another device.</p>}
    </div>
  )
}
