import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAlbum } from '../context/album-context.ts'
import { answerTrivia, fetchTrivia, messageFromError } from '../lib/api.ts'
import { TRIVIA_COOLDOWN_SECONDS, TRIVIA_DUST_MAX, TRIVIA_DUST_MIN } from '../lib/game.ts'
import type { TriviaState } from '../types.ts'

function formatWait(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${minutes}:${rest.toString().padStart(2, '0')}`
}

export function TriviaPage() {
  const { refresh } = useAlbum()
  const [state, setState] = useState<TriviaState | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [pending, setPending] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchTrivia()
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

  useEffect(() => {
    if (!state || state.question || state.secondsLeft <= 0) return
    const delay = Math.max(0, new Date(state.readyAt).getTime() - Date.now()) + 400
    let cancelled = false
    const timer = window.setTimeout(() => {
      void fetchTrivia()
        .then((next) => {
          if (cancelled) return
          setState(next)
          if (next.question) setNotice(null)
        })
        .catch((caught: unknown) => {
          if (!cancelled) setError(messageFromError(caught))
        })
    }, delay)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [state])

  async function onAnswer(choiceIndex: number) {
    if (!state?.question) return
    setPending(choiceIndex)
    setError(null)
    try {
      const result = await answerTrivia(state.question.id, choiceIndex)
      setState({
        readyAt: result.readyAt,
        secondsLeft: result.secondsLeft,
        question: null,
      })
      setNotice(
        result.correct
          ? `Correct. +${result.dustGained} dust.`
          : `Not this time. The answer was ${result.answer}.`,
      )
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(null)
    }
  }

  const waiting = state !== null && state.question === null && new Date(state.readyAt).getTime() > now
  const secondsLeft = waiting ? Math.max(0, Math.ceil((new Date(state.readyAt).getTime() - now) / 1000)) : 0

  return (
    <div className="page">
      <p className="eyebrow">Trivia</p>
      <div className="page-head">
        <div>
          <h1>{waiting ? `Next question in ${formatWait(secondsLeft)}` : 'One question.'}</h1>
          <p className="lede">
            A correct answer pays {TRIVIA_DUST_MIN}–{TRIVIA_DUST_MAX} dust at random. Right or wrong, the next question waits {TRIVIA_COOLDOWN_SECONDS / 60} minutes.
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {notice ? <p className="notice">{notice}</p> : null}
      {!state && !error ? <p className="lede">Loading a question…</p> : null}

      {state?.question ? (
        <div className="trivia">
          <p className="prompt">{state.question.prompt}</p>
          <div className="choice-list">
            {state.question.choices.map((choice, index) => (
              <button
                key={`${state.question?.id}-${index}`}
                className="button secondary"
                type="button"
                disabled={pending !== null}
                onClick={() => void onAnswer(index)}
              >
                {pending === index ? 'Checking…' : choice}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {state && !state.question && !waiting && !error ? (
        <p className="lede">No questions yet. The admin can add some from Catalog.</p>
      ) : null}
    </div>
  )
}
