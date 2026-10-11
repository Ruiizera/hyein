import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { doWork, fetchWork, messageFromError } from '../lib/api.ts'
import { WORK_COOLDOWN_SECONDS, WORK_DUST_MAX, WORK_DUST_MIN, WORK_PHRASES } from '../lib/game.ts'
import type { WorkResult, WorkState } from '../types.ts'

function formatWait(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${minutes}:${rest.toString().padStart(2, '0')}`
}

function randomPhrase(): string {
  const index = Math.floor(Math.random() * WORK_PHRASES.length)
  return WORK_PHRASES[index] ?? WORK_PHRASES[0]
}

export function WorkPage() {
  const { cards, refresh } = useAlbum()
  const [state, setState] = useState<WorkState | null>(null)
  const [result, setResult] = useState<WorkResult | null>(null)
  const [phrase, setPhrase] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchWork()
      .then((next) => {
        if (!cancelled) setState(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFromError(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  async function onWork() {
    setPending(true)
    setError(null)
    try {
      const next = await doWork()
      setResult(next)
      setPhrase(randomPhrase())
      setState({ readyAt: next.readyAt, secondsLeft: next.secondsLeft })
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  const waiting = state !== null && new Date(state.readyAt).getTime() > now
  const secondsLeft = waiting ? Math.max(0, Math.ceil((new Date(state.readyAt).getTime() - now) / 1000)) : 0
  const pull = result?.pull

  return (
    <div className="page">
      <p className="eyebrow">Work</p>
      <div className="page-head">
        <div>
          <h1>{waiting ? `Next shift in ${formatWait(secondsLeft)}` : 'Clock in.'}</h1>
          <p className="lede">
            A shift pays one random card and {WORK_DUST_MIN}–{WORK_DUST_MAX} dust. Then you wait {WORK_COOLDOWN_SECONDS / 60} minutes.
            Legendaries stay a set reward.
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {!state && !error ? <p className="lede">Checking the schedule…</p> : null}
      <div className="actions">
        <button className="button" type="button" disabled={pending || waiting || !state} onClick={() => void onWork()}>
          {pending ? 'Working…' : waiting ? `Back in ${formatWait(secondsLeft)}` : 'Work'}
        </button>
      </div>
      {phrase ? <p className="prompt">{phrase}</p> : null}
      {result ? <p className="notice">+{result.dustGained} dust.</p> : null}
      {pull ? (
        <ol className="pulls">
          <li>
            <CardFace
              name={pull.name}
              groupName={pull.group_name}
              rarity={pull.rarity}
              accent={pull.accent}
              imageUrl={cards.find((card) => card.id === pull.card_id)?.image_url}
              badge={pull.duplicate ? 'Duplicate' : 'New'}
              tone={pull.duplicate ? 'dupe' : 'fresh'}
            />
          </li>
        </ol>
      ) : null}
    </div>
  )
}
