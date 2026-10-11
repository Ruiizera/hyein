import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { messageFromError, updatePassword } from '../lib/api.ts'
import { getSupabase } from '../lib/supabase.ts'

function readRecoveryLink(): boolean {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  return (
    search.has('code') ||
    search.get('type') === 'recovery' ||
    hash.get('type') === 'recovery' ||
    hash.has('access_token')
  )
}

function readLinkError(): string | null {
  const search = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const description = search.get('error_description') ?? hash.get('error_description')
  if (!search.get('error') && !hash.get('error')) return null
  return description?.replace(/\+/g, ' ') || 'This reset link could not be opened.'
}

export function ResetPasswordPage() {
  const navigate = useNavigate()
  const [hasLink] = useState(readRecoveryLink)
  const [linkError] = useState(readLinkError)
  const needsSession = hasLink && !linkError
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [ready, setReady] = useState(!needsSession)
  const [canReset, setCanReset] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(linkError)
  const canSubmit = password.length >= 6 && confirm.length >= 6

  useEffect(() => {
    if (!needsSession) return

    let cancelled = false
    const supabase = getSupabase()
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (cancelled || event !== 'PASSWORD_RECOVERY') return
      setCanReset(true)
      setReady(true)
    })

    void (async () => {
      const { data, error: sessionError } = await supabase.auth.getSession()
      if (cancelled) return
      if (sessionError) setError(sessionError.message)
      else if (data.session) setCanReset(true)
      setReady(true)
    })()

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [needsSession])

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password !== confirm) {
      setError('Those passwords do not match.')
      return
    }
    setPending(true)
    setError(null)
    try {
      await updatePassword(password)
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
      <h1>{canReset ? 'Choose a new password.' : 'Reset link expired.'}</h1>
      {canReset ? (
        <>
          <p className="lede">Use at least 6 characters. This replaces the password for your album.</p>
          <form className="join-form" onSubmit={(event) => void onSubmit(event)}>
            <label htmlFor="new-password">New password</label>
            <input
              id="new-password"
              name="new-password"
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <label htmlFor="confirm-password">Confirm password</label>
            <input
              id="confirm-password"
              name="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={6}
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              required
            />
            {error ? <p className="banner">{error}</p> : null}
            <button className="button" type="submit" disabled={pending || !canSubmit}>
              {pending ? 'Saving…' : 'Save password'}
            </button>
          </form>
        </>
      ) : (
        <>
          <p className="lede">This reset link is invalid or has expired.</p>
          {error ? <p className="banner">{error}</p> : null}
          <Link className="button" to="/join?reset=1">
            Request a new link
          </Link>
        </>
      )}
    </div>
  )
}
