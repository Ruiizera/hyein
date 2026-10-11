import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAlbum } from '../context/album-context.ts'
import {
  becomeAdmin,
  createCard,
  createTrivia,
  deleteCard,
  deleteTrivia,
  fetchTriviaQuestions,
  messageFromError,
  replaceCardImage,
  updateTrivia,
} from '../lib/api.ts'
import { TRIVIA_COOLDOWN_SECONDS, TRIVIA_DUST_MAX, TRIVIA_DUST_MIN } from '../lib/game.ts'
import type { TriviaAdminQuestion } from '../types.ts'

function TriviaEditor() {
  const [prompt, setPrompt] = useState('')
  const [choices, setChoices] = useState(['', ''])
  const [answerIndex, setAnswerIndex] = useState(0)
  const [questions, setQuestions] = useState<TriviaAdminQuestion[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editPrompt, setEditPrompt] = useState('')
  const [editChoices, setEditChoices] = useState<string[]>([])
  const [editAnswer, setEditAnswer] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchTriviaQuestions()
      .then((next) => {
        if (!cancelled) setQuestions(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFromError(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  function updateChoice(index: number, value: string) {
    setChoices((current) => current.map((choice, choiceIndex) => (choiceIndex === index ? value : choice)))
  }

  function removeChoice(index: number) {
    setChoices((current) => current.filter((_, choiceIndex) => choiceIndex !== index))
    setAnswerIndex((current) => {
      if (current === index) return 0
      if (current > index) return current - 1
      return current
    })
  }

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const nextChoices = choices.map((choice) => choice.trim())
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await createTrivia({ prompt, choices: nextChoices, answerIndex })
      setQuestions(await fetchTriviaQuestions())
      setPrompt('')
      setChoices(['', ''])
      setAnswerIndex(0)
      setNotice('Question added.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  function startEdit(question: TriviaAdminQuestion) {
    setEditingId(question.id)
    setEditPrompt(question.prompt)
    setEditChoices([...question.choices])
    setEditAnswer(question.answerIndex)
    setError(null)
    setNotice(null)
  }

  function updateEditChoice(index: number, value: string) {
    setEditChoices((current) => current.map((choice, choiceIndex) => (choiceIndex === index ? value : choice)))
  }

  function removeEditChoice(index: number) {
    setEditChoices((current) => current.filter((_, choiceIndex) => choiceIndex !== index))
    setEditAnswer((current) => {
      if (current === index) return 0
      if (current > index) return current - 1
      return current
    })
  }

  async function onSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingId) return
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await updateTrivia({
        id: editingId,
        prompt: editPrompt,
        choices: editChoices.map((choice) => choice.trim()),
        answerIndex: editAnswer,
      })
      setQuestions(await fetchTriviaQuestions())
      setEditingId(null)
      setNotice('Question updated.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onDelete(questionId: string) {
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await deleteTrivia(questionId)
      if (editingId === questionId) setEditingId(null)
      setQuestions(await fetchTriviaQuestions())
      setNotice('Question removed.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  const minutes = TRIVIA_COOLDOWN_SECONDS / 60

  return (
    <>
      <p className="lede">
        A correct answer pays {TRIVIA_DUST_MIN}–{TRIVIA_DUST_MAX} dust at random. The player then waits {minutes} minutes.
      </p>
      {error ? <p className="banner">{error}</p> : null}
      {notice ? <p className="notice">{notice}</p> : null}
      <form className="join-form catalog-form" onSubmit={(event) => void onCreate(event)}>
        <label htmlFor="trivia-prompt">Question</label>
        <textarea id="trivia-prompt" value={prompt} onChange={(event) => setPrompt(event.target.value)} required maxLength={200} />
        <fieldset className="choice-editor">
          <legend>Choices</legend>
          {choices.map((choice, index) => (
            <div key={index} className="choice-edit">
              <label className="mark-answer">
                <input
                  type="radio"
                  name="trivia-answer"
                  checked={answerIndex === index}
                  onChange={() => setAnswerIndex(index)}
                />
                Answer
              </label>
              <input
                aria-label={`Choice ${index + 1}`}
                value={choice}
                onChange={(event) => updateChoice(index, event.target.value)}
                required
                maxLength={80}
              />
              {choices.length > 2 ? (
                <button className="button secondary" type="button" onClick={() => removeChoice(index)}>
                  Remove
                </button>
              ) : null}
            </div>
          ))}
        </fieldset>
        {choices.length < 4 ? (
          <button className="button secondary" type="button" onClick={() => setChoices((current) => [...current, ''])}>
            Add choice
          </button>
        ) : null}
        <button className="button" type="submit" disabled={pending || prompt.trim().length === 0}>
          {pending ? 'Saving…' : 'Add question'}
        </button>
      </form>
      {questions.length === 0 ? <p className="lede">No questions yet.</p> : null}
      <ul className="catalog-list">
        {questions.map((question) => (
          <li key={question.id}>
            {editingId === question.id ? (
              <form className="trivia-edit" onSubmit={(event) => void onSaveEdit(event)}>
                <label htmlFor={`edit-prompt-${question.id}`}>Question</label>
                <textarea
                  id={`edit-prompt-${question.id}`}
                  value={editPrompt}
                  onChange={(event) => setEditPrompt(event.target.value)}
                  required
                  maxLength={200}
                />
                <fieldset className="choice-editor">
                  <legend>Choices</legend>
                  {editChoices.map((choice, index) => (
                    <div key={`${question.id}-${index}`} className="choice-edit">
                      <label className="mark-answer">
                        <input
                          type="radio"
                          name={`trivia-edit-${question.id}`}
                          checked={editAnswer === index}
                          onChange={() => setEditAnswer(index)}
                        />
                        Answer
                      </label>
                      <input
                        aria-label={`Choice ${index + 1}`}
                        value={choice}
                        onChange={(event) => updateEditChoice(index, event.target.value)}
                        required
                        maxLength={80}
                      />
                      {editChoices.length > 2 ? (
                        <button className="button secondary" type="button" onClick={() => removeEditChoice(index)}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  ))}
                </fieldset>
                {editChoices.length < 4 ? (
                  <button className="button secondary" type="button" onClick={() => setEditChoices((current) => [...current, ''])}>
                    Add choice
                  </button>
                ) : null}
                <div className="row-actions">
                  <button className="button" type="submit" disabled={pending || editPrompt.trim().length === 0}>
                    {pending ? 'Saving…' : 'Save'}
                  </button>
                  <button className="button secondary" type="button" disabled={pending} onClick={() => setEditingId(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div>
                  <strong>{question.prompt}</strong>
                  <p>
                    {question.choices.map((choice, index) => (
                      <span key={`${question.id}-${index}`}>
                        {index > 0 ? ' · ' : null}
                        {index === question.answerIndex ? <span className="answer-mark">{choice}</span> : choice}
                      </span>
                    ))}
                  </p>
                </div>
                <div className="row-actions">
                  <button className="button secondary" type="button" disabled={pending} onClick={() => startEdit(question)}>
                    Edit
                  </button>
                  <button className="button secondary" type="button" disabled={pending} onClick={() => void onDelete(question.id)}>
                    Remove
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function AdminPage() {
  const { cards, admin, refresh } = useAlbum()
  const groups = [...new Map(cards.map((card) => [card.group_id, card.group_name])).entries()]
  const [groupId, setGroupId] = useState(groups[0]?.[0] ?? '')
  const [newGroupName, setNewGroupName] = useState('')
  const [cardName, setCardName] = useState('')
  const [rarity, setRarity] = useState(1)
  const [accent, setAccent] = useState('#f0a7c0')
  const [file, setFile] = useState<File | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [tab, setTab] = useState<'cards' | 'trivia'>('cards')
  const [starFilter, setStarFilter] = useState<number | null>(null)
  const [groupFilter, setGroupFilter] = useState<string | null>(null)
  const groupFilterId = groups.some(([id]) => id === groupFilter) ? groupFilter : null
  const groupFilterName = groups.find(([id]) => id === groupFilterId)?.[1] ?? null
  const visibleCards = cards.filter((card) => {
    if (starFilter !== null && card.rarity !== starFilter) return false
    if (groupFilterId !== null && card.group_id !== groupFilterId) return false
    return true
  })

  async function onBecomeAdmin() {
    setPending(true)
    setError(null)
    try {
      await becomeAdmin()
      await refresh()
      setNotice('You are the catalog admin.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const chosen = groups.find((group) => group[0] === groupId)
    const groupName = chosen?.[1] ?? newGroupName.trim()
    const nextGroupId = chosen?.[0] ?? slug(newGroupName)
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await createCard({
        groupId: nextGroupId,
        groupName,
        name: cardName,
        rarity,
        accent,
        file,
      })
      await refresh()
      setCardName('')
      setFile(null)
      setNotice('Card added.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onReplace(cardIdValue: string, nextFile: File | undefined) {
    if (!nextFile) return
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await replaceCardImage(cardIdValue, nextFile)
      await refresh()
      setNotice('Image updated.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onDelete(cardIdValue: string) {
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await deleteCard(cardIdValue)
      await refresh()
      setNotice('Card removed.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="page">
      <p className="eyebrow">Catalog</p>
      <div className="page-head">
        <div>
          <h1>{admin.isAdmin && tab === 'trivia' ? 'Trivia' : 'Add cards'}</h1>
          <p className="lede">
            {admin.isAdmin && tab === 'trivia'
              ? 'Write a question, add the choices, and mark the right one.'
              : 'Upload a picture, pick the group and the star level, and the card joins the album.'}
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {notice ? <p className="notice">{notice}</p> : null}

      {!admin.ready ? (
        <p className="banner">Run supabase/migrations/002_admin_images.sql in the Supabase SQL editor, then refresh.</p>
      ) : null}

      {admin.ready && !admin.hasAdmin ? (
        <button className="button" type="button" disabled={pending} onClick={() => void onBecomeAdmin()}>
          Make me the admin
        </button>
      ) : null}

      {admin.ready && admin.hasAdmin && !admin.isAdmin ? (
        <p className="lede">Only the album admin can add cards and trivia.</p>
      ) : null}

      {admin.isAdmin ? (
        <>
          <div className="tabs" role="tablist" aria-label="Catalog">
            <button type="button" role="tab" aria-selected={tab === 'cards'} onClick={() => setTab('cards')}>
              Cards
            </button>
            <button type="button" role="tab" aria-selected={tab === 'trivia'} onClick={() => setTab('trivia')}>
              Trivia
            </button>
          </div>
          {tab === 'trivia' ? <TriviaEditor /> : null}
          {tab === 'cards' ? (
          <>
          <form className="join-form catalog-form" onSubmit={(event) => void onCreate(event)}>
            <label htmlFor="card-group">Group</label>
            <select id="card-group" value={groupId} onChange={(event) => setGroupId(event.target.value)}>
              {groups.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              <option value="">New group</option>
            </select>
            {groupId === '' ? (
              <>
                <label htmlFor="new-group">New group name</label>
                <input id="new-group" value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} required />
              </>
            ) : null}
            <label htmlFor="card-name">Card name</label>
            <input id="card-name" value={cardName} onChange={(event) => setCardName(event.target.value)} required />
            <label htmlFor="card-rarity">Stars</label>
            <select id="card-rarity" value={rarity} onChange={(event) => setRarity(Number(event.target.value))}>
              {[1, 2, 3, 4, 5].map((star) => (
                <option key={star} value={star}>
                  {star} star
                </option>
              ))}
            </select>
            <label htmlFor="card-accent">Accent</label>
            <input id="card-accent" type="color" value={accent} onChange={(event) => setAccent(event.target.value)} />
            <label htmlFor="card-image">Image</label>
            <input
              id="card-image"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <button className="button" type="submit" disabled={pending || cardName.trim().length === 0}>
              {pending ? 'Saving…' : 'Add card'}
            </button>
          </form>

          <div className="catalog-filters">
            <label className="filter-field" htmlFor="catalog-group-filter">
              Group
              <select
                id="catalog-group-filter"
                value={groupFilterId ?? ''}
                onChange={(event) => setGroupFilter(event.target.value === '' ? null : event.target.value)}
              >
                <option value="">All groups</option>
                {groups.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <div className="star-filter" role="group" aria-label="Filter by stars">
              <button type="button" aria-pressed={starFilter === null} onClick={() => setStarFilter(null)}>
                All
              </button>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  aria-pressed={starFilter === star}
                  onClick={() => setStarFilter(star)}
                >
                  {star}★
                </button>
              ))}
            </div>
          </div>
          <p className="quiet catalog-count">
            {visibleCards.length} card{visibleCards.length === 1 ? '' : 's'}
            {groupFilterName ? ` in ${groupFilterName}` : ''}
            {starFilter !== null ? ` at ${starFilter}★` : ''}
          </p>
          {visibleCards.length === 0 ? (
            <p className="lede">
              {cards.length === 0
                ? 'No cards yet.'
                : groupFilterName && starFilter !== null
                  ? `No ${starFilter}★ cards in ${groupFilterName}.`
                  : groupFilterName
                    ? `No cards in ${groupFilterName}.`
                    : 'No cards at this star level.'}
            </p>
          ) : (
          <ul className="catalog-list">
            {visibleCards.map((card) => (
              <li key={card.id}>
                <div>
                  <strong>{card.name}</strong>
                  <p>
                    {card.group_name} · {card.rarity}★{card.image_url ? '' : ' · no image'}
                  </p>
                </div>
                <label className="button secondary">
                  Replace image
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={(event) => void onReplace(card.id, event.target.files?.[0])}
                  />
                </label>
                <button className="button secondary" type="button" disabled={pending} onClick={() => void onDelete(card.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          )}
          </>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
