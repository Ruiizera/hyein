import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAlbum } from '../context/album-context.ts'
import {
  becomeAdmin,
  createCard,
  createTrivia,
  deleteCard,
  deleteTrivia,
  fetchAdminRequests,
  fetchPlayerAlbum,
  fetchPlayers,
  fetchTriviaQuestions,
  grantPlayerCard,
  grantPlayerDust,
  messageFromError,
  requestAdmin,
  reviewAdminRequest,
  revokePlayerCard,
  updateCard,
  updateTrivia,
  type AdminRequest,
  type PlayerAlbumCard,
  type PlayerListEntry,
} from '../lib/api.ts'
import { TRIVIA_COOLDOWN_SECONDS, TRIVIA_DUST_MAX, TRIVIA_DUST_MIN } from '../lib/game.ts'
import type { Card, TriviaAdminQuestion } from '../types.ts'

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

function PlayerAlbums({
  cards,
  players,
  playersError,
  loadingPlayers,
  openPlayerId,
  album,
  albumError,
  loadingAlbum,
  grantCardId,
  pending,
  onOpen,
  onGrantCardId,
  onGrant,
  onGrantDust,
  onRevoke,
}: {
  cards: Card[]
  players: PlayerListEntry[]
  playersError: string | null
  loadingPlayers: boolean
  openPlayerId: string | null
  album: PlayerAlbumCard[]
  albumError: string | null
  loadingAlbum: boolean
  grantCardId: string
  pending: boolean
  onOpen: (playerId: string) => void
  onGrantCardId: (cardId: string) => void
  onGrant: (playerId: string, cardId: string) => Promise<void>
  onGrantDust: (playerId: string, amount: number) => Promise<void>
  onRevoke: (playerId: string, card: PlayerAlbumCard) => Promise<void>
}) {
  const [dustAmount, setDustAmount] = useState('100')
  const openPlayer = players.find((entry) => entry.id === openPlayerId) ?? null
  const dust = Number(dustAmount)
  const dustReady = Number.isInteger(dust) && dust >= 1 && dust <= 100000
  const choices = [...cards].sort(
    (a, b) => a.group_name.localeCompare(b.group_name) || a.rarity - b.rarity || a.name.localeCompare(b.name),
  )

  return (
    <>
      {playersError ? <p className="banner">{playersError}</p> : null}
      {loadingPlayers ? <p className="lede">Loading players…</p> : null}
      {!loadingPlayers && !playersError && players.length === 0 ? <p className="lede">No albums yet.</p> : null}
      {!loadingPlayers && !playersError && players.length > 0 ? (
        <ul className="catalog-list">
          {players.map((entry) => (
            <li key={entry.id}>
              <div>
                <strong>{entry.displayName}</strong>
                <p>
                  {entry.stardust} dust{entry.isAdmin ? ' · admin' : ''}
                </p>
              </div>
              <button
                className="button secondary"
                type="button"
                aria-pressed={openPlayerId === entry.id}
                onClick={() => onOpen(entry.id)}
              >
                {openPlayerId === entry.id ? 'Viewing cards' : 'Cards'}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {openPlayer ? (
        <section className="player-album">
          <h2>{openPlayer.displayName}</h2>
          <p className="lede">{openPlayer.stardust} dust</p>
          <form
            className="join-form catalog-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (dustReady) void onGrantDust(openPlayer.id, dust)
            }}
          >
            <label htmlFor="grant-dust">Add dust</label>
            <input
              id="grant-dust"
              inputMode="numeric"
              min={1}
              max={100000}
              value={dustAmount}
              onChange={(event) => setDustAmount(event.target.value)}
            />
            <button className="button" type="submit" disabled={pending || !dustReady}>
              {pending ? 'Saving…' : 'Add dust'}
            </button>
          </form>
          {albumError ? <p className="banner">{albumError}</p> : null}
          {loadingAlbum ? <p className="lede">Loading cards…</p> : null}
          {!loadingAlbum && !albumError && album.length === 0 ? <p className="lede">This album has no cards.</p> : null}
          {!loadingAlbum && album.length > 0 ? (
            <ul className="catalog-list">
              {album.map((card) => (
                <li key={card.cardId}>
                  <div>
                    <strong>{card.name}</strong>
                    <p>
                      {card.groupName} · {card.rarity}★ · {card.count}
                    </p>
                  </div>
                  <button className="button secondary" type="button" disabled={pending} onClick={() => void onRevoke(openPlayer.id, card)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form
            className="join-form catalog-form"
            onSubmit={(event) => {
              event.preventDefault()
              if (grantCardId) void onGrant(openPlayer.id, grantCardId)
            }}
          >
            <label htmlFor="grant-card">Add a card</label>
            <select id="grant-card" value={grantCardId} onChange={(event) => onGrantCardId(event.target.value)}>
              <option value="">Choose a card</option>
              {choices.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.group_name} · {card.name} · {card.rarity}★
                </option>
              ))}
            </select>
            <button className="button" type="submit" disabled={pending || grantCardId === '' || choices.length === 0}>
              {pending ? 'Saving…' : 'Add card'}
            </button>
          </form>
        </section>
      ) : null}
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
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editGroupId, setEditGroupId] = useState('')
  const [editNewGroup, setEditNewGroup] = useState('')
  const [editName, setEditName] = useState('')
  const [editRarity, setEditRarity] = useState(1)
  const [editAccent, setEditAccent] = useState('#f0a7c0')
  const [editFile, setEditFile] = useState<File | null>(null)
  const [tab, setTab] = useState<'cards' | 'trivia' | 'requests' | 'players'>(admin.isAdmin ? 'cards' : 'requests')
  const [requests, setRequests] = useState<AdminRequest[]>([])
  const [requestsError, setRequestsError] = useState<string | null>(null)
  const [loadingRequests, setLoadingRequests] = useState(false)
  const [players, setPlayers] = useState<PlayerListEntry[]>([])
  const [playersError, setPlayersError] = useState<string | null>(null)
  const [loadingPlayers, setLoadingPlayers] = useState(false)
  const [openPlayerId, setOpenPlayerId] = useState<string | null>(null)
  const [album, setAlbum] = useState<PlayerAlbumCard[]>([])
  const [albumError, setAlbumError] = useState<string | null>(null)
  const [loadingAlbum, setLoadingAlbum] = useState(false)
  const [grantCardId, setGrantCardId] = useState('')
  const [starFilter, setStarFilter] = useState<number | null>(null)
  const [groupFilter, setGroupFilter] = useState<string | null>(null)
  const groupFilterId = groups.some(([id]) => id === groupFilter) ? groupFilter : null
  const groupFilterName = groups.find(([id]) => id === groupFilterId)?.[1] ?? null
  const visibleCards = cards.filter((card) => {
    if (starFilter !== null && card.rarity !== starFilter) return false
    if (groupFilterId !== null && card.group_id !== groupFilterId) return false
    return true
  })

  useEffect(() => {
    if (tab !== 'requests' || !admin.isAdmin || !admin.requestsReady) return
    let cancelled = false
    void fetchAdminRequests()
      .then((next) => {
        if (!cancelled) {
          setRequests(next)
          setRequestsError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setRequestsError(messageFromError(caught))
      })
      .finally(() => {
        if (!cancelled) setLoadingRequests(false)
      })
    return () => {
      cancelled = true
    }
  }, [tab, admin.isAdmin, admin.requestsReady, admin.pendingCount])

  useEffect(() => {
    if (tab !== 'players' || !admin.isAdmin) return
    let cancelled = false
    void fetchPlayers()
      .then((next) => {
        if (!cancelled) {
          setPlayers(next)
          setPlayersError(null)
        }
      })
      .catch((caught: unknown) => {
        if (!cancelled) setPlayersError(messageFromError(caught))
      })
      .finally(() => {
        if (!cancelled) setLoadingPlayers(false)
      })
    return () => {
      cancelled = true
    }
  }, [tab, admin.isAdmin])

  async function onBecomeAdmin() {
    setPending(true)
    setError(null)
    try {
      await becomeAdmin()
      await refresh()
      setTab('cards')
      setNotice('You are the catalog admin.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onRequestAdmin() {
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await requestAdmin()
      await refresh()
      setNotice('Request sent. The admin can approve it from Requests.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onReview(requestId: string, approve: boolean) {
    setPending(true)
    setLoadingRequests(true)
    setError(null)
    setNotice(null)
    try {
      await reviewAdminRequest(requestId, approve)
      await refresh()
      setNotice(approve ? 'They can add cards now.' : 'Request declined.')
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

  function startEdit(card: Card) {
    setEditingId(card.id)
    setEditGroupId(card.group_id)
    setEditNewGroup('')
    setEditName(card.name)
    setEditRarity(card.rarity)
    setEditAccent(card.accent)
    setEditFile(null)
    setError(null)
    setNotice(null)
  }

  async function onSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingId) return
    const chosen = groups.find((group) => group[0] === editGroupId)
    const groupName = chosen?.[1] ?? editNewGroup.trim()
    const nextGroupId = chosen?.[0] ?? slug(editNewGroup)
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await updateCard({
        id: editingId,
        groupId: nextGroupId,
        groupName,
        name: editName,
        rarity: editRarity,
        accent: editAccent,
        file: editFile,
      })
      await refresh()
      setEditingId(null)
      setNotice('Card updated. Players who already own it still have it.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  async function onDelete(cardIdValue: string) {
    const card = cards.find((item) => item.id === cardIdValue)
    const label = card?.name ?? 'this card'
    if (!window.confirm(`Remove ${label}? It will disappear from every album.`)) return
    setPending(true)
    setError(null)
    setNotice(null)
    try {
      await deleteCard(cardIdValue)
      if (editingId === cardIdValue) setEditingId(null)
      await refresh()
      setNotice('Card removed from the catalog and every album.')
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
          <h1>
            {tab === 'trivia' ? 'Trivia' : tab === 'requests' ? 'Requests' : tab === 'players' ? 'Players' : 'Cards'}
          </h1>
          <p className="lede">
            {tab === 'trivia'
              ? 'Write a question, add the choices, and mark the right one.'
              : tab === 'players'
                ? 'Open a player to see their cards, add dust, or add and remove one copy of a card.'
                : tab === 'cards'
                  ? 'Upload a picture, pick the group and the star level, and the card joins the album. Editing keeps the card in albums that already have it. Removing it takes it out of every album.'
                  : admin.hasAdmin
                    ? 'Players ask here. A current admin has to approve before anyone else can add cards.'
                    : 'Nobody is admin yet. The first person can take that role. After that, other players have to ask.'}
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

      {admin.ready ? (
        <div className="tabs" role="tablist" aria-label="Catalog">
          <button type="button" role="tab" aria-selected={tab === 'cards'} onClick={() => setTab('cards')}>
            Cards
          </button>
          {admin.isAdmin ? (
            <button type="button" role="tab" aria-selected={tab === 'trivia'} onClick={() => setTab('trivia')}>
              Trivia
            </button>
          ) : null}
          {admin.isAdmin ? (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'players'}
              onClick={() => {
                setLoadingPlayers(true)
                setTab('players')
              }}
            >
              Players
            </button>
          ) : null}
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'requests'}
            onClick={() => {
              if (admin.isAdmin) setLoadingRequests(true)
              setTab('requests')
            }}
          >
            Requests
            {admin.isAdmin && admin.pendingCount > 0 ? <span className="tab-count">{admin.pendingCount}</span> : null}
          </button>
        </div>
      ) : null}

      {tab === 'requests' && admin.ready && admin.hasAdmin && !admin.requestsReady ? (
        <p className="banner">Run supabase/migrations/003_admin_requests.sql in the Supabase SQL editor, then refresh.</p>
      ) : null}

      {tab === 'requests' && admin.ready && !admin.hasAdmin ? (
        <button className="button" type="button" disabled={pending} onClick={() => void onBecomeAdmin()}>
          Make me the admin
        </button>
      ) : null}

      {tab === 'requests' && admin.requestsReady && admin.hasAdmin && !admin.isAdmin && admin.requestStatus === 'pending' ? (
        <p className="lede">Your request is waiting. The admin will see it on this tab.</p>
      ) : null}

      {tab === 'requests' && admin.requestsReady && admin.hasAdmin && !admin.isAdmin && admin.requestStatus === 'denied' ? (
        <>
          <p className="lede">The admin declined this request. You can ask again.</p>
          <button className="button" type="button" disabled={pending} onClick={() => void onRequestAdmin()}>
            Request again
          </button>
        </>
      ) : null}

      {tab === 'requests' && admin.requestsReady && admin.hasAdmin && !admin.isAdmin && admin.requestStatus === null ? (
        <button className="button" type="button" disabled={pending} onClick={() => void onRequestAdmin()}>
          Request admin access
        </button>
      ) : null}

      {tab === 'requests' && admin.isAdmin && admin.requestsReady ? (
        <>
          {requestsError ? <p className="banner">{requestsError}</p> : null}
          {loadingRequests ? <p className="lede">Loading requests…</p> : null}
          {!loadingRequests && !requestsError && requests.length === 0 ? <p className="lede">No requests waiting.</p> : null}
          <ul className="catalog-list">
            {requests.map((request) => (
              <li key={request.id}>
                <div>
                  <strong>{request.displayName}</strong>
                  <p>{request.createdAt ? new Date(request.createdAt).toLocaleString() : 'Waiting'}</p>
                </div>
                <div className="row-actions">
                  <button className="button" type="button" disabled={pending} onClick={() => void onReview(request.id, true)}>
                    Approve
                  </button>
                  <button
                    className="button secondary"
                    type="button"
                    disabled={pending}
                    onClick={() => void onReview(request.id, false)}
                  >
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {tab === 'cards' && admin.ready && !admin.isAdmin ? (
        <p className="lede">
          {admin.hasAdmin
            ? 'Only an admin can add cards. Ask from the Requests tab.'
            : 'Nobody is admin yet. Claim that role from the Requests tab.'}
        </p>
      ) : null}

      {tab === 'players' && admin.isAdmin ? (
        <PlayerAlbums
          cards={cards}
          players={players}
          playersError={playersError}
          loadingPlayers={loadingPlayers}
          openPlayerId={openPlayerId}
          album={album}
          albumError={albumError}
          loadingAlbum={loadingAlbum}
          grantCardId={grantCardId}
          pending={pending}
          onOpen={(playerId) => {
            setOpenPlayerId(playerId)
            setGrantCardId('')
            setLoadingAlbum(true)
            setAlbumError(null)
            void fetchPlayerAlbum(playerId)
              .then((next) => {
                setAlbum(next)
                setAlbumError(null)
              })
              .catch((caught: unknown) => setAlbumError(messageFromError(caught)))
              .finally(() => setLoadingAlbum(false))
          }}
          onGrantCardId={setGrantCardId}
          onGrantDust={async (playerId, amount) => {
            setPending(true)
            setError(null)
            setNotice(null)
            try {
              const stardust = await grantPlayerDust(playerId, amount)
              setPlayers((current) => current.map((entry) => (entry.id === playerId ? { ...entry, stardust } : entry)))
              setNotice(`Added ${amount} dust.`)
            } catch (caught) {
              setError(messageFromError(caught))
            } finally {
              setPending(false)
            }
          }}
          onGrant={async (playerId, cardId) => {
            setPending(true)
            setError(null)
            setNotice(null)
            try {
              await grantPlayerCard(playerId, cardId)
              setAlbum(await fetchPlayerAlbum(playerId))
              setNotice('Card added.')
            } catch (caught) {
              setError(messageFromError(caught))
            } finally {
              setPending(false)
            }
          }}
          onRevoke={async (playerId, card) => {
            if (!window.confirm(`Remove one ${card.name} from this album?`)) return
            setPending(true)
            setError(null)
            setNotice(null)
            try {
              await revokePlayerCard(playerId, card.cardId)
              setAlbum(await fetchPlayerAlbum(playerId))
              setNotice('Card removed.')
            } catch (caught) {
              setError(messageFromError(caught))
            } finally {
              setPending(false)
            }
          }}
        />
      ) : null}

      {tab === 'trivia' && admin.isAdmin ? <TriviaEditor /> : null}

      {tab === 'cards' && admin.isAdmin ? (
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
            {rarity === 5 ? (
              <p className="field-note">A group can have several 5★ cards. A player who finishes 1★–4★ chooses one of them.</p>
            ) : null}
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
                {editingId === card.id ? (
                  <form className="catalog-edit" onSubmit={(event) => void onSaveEdit(event)}>
                    <label htmlFor={`edit-group-${card.id}`}>Group</label>
                    <select
                      id={`edit-group-${card.id}`}
                      value={editGroupId}
                      onChange={(event) => setEditGroupId(event.target.value)}
                    >
                      {groups.map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                      <option value="">New group</option>
                    </select>
                    {editGroupId === '' ? (
                      <>
                        <label htmlFor={`edit-new-group-${card.id}`}>New group name</label>
                        <input
                          id={`edit-new-group-${card.id}`}
                          value={editNewGroup}
                          onChange={(event) => setEditNewGroup(event.target.value)}
                          required
                        />
                      </>
                    ) : null}
                    <label htmlFor={`edit-name-${card.id}`}>Card name</label>
                    <input
                      id={`edit-name-${card.id}`}
                      value={editName}
                      onChange={(event) => setEditName(event.target.value)}
                      required
                    />
                    <label htmlFor={`edit-rarity-${card.id}`}>Stars</label>
                    <select
                      id={`edit-rarity-${card.id}`}
                      value={editRarity}
                      onChange={(event) => setEditRarity(Number(event.target.value))}
                    >
                      {[1, 2, 3, 4, 5].map((star) => (
                        <option key={star} value={star}>
                          {star} star
                        </option>
                      ))}
                    </select>
                    {editRarity === 5 ? (
                      <p className="field-note">Several 5★ cards can share a group. Players who finish 1★–4★ choose one.</p>
                    ) : null}
                    <label htmlFor={`edit-accent-${card.id}`}>Accent</label>
                    <input
                      id={`edit-accent-${card.id}`}
                      type="color"
                      value={editAccent}
                      onChange={(event) => setEditAccent(event.target.value)}
                    />
                    <label htmlFor={`edit-image-${card.id}`}>New image</label>
                    <input
                      id={`edit-image-${card.id}`}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={(event) => setEditFile(event.target.files?.[0] ?? null)}
                    />
                    <div className="catalog-actions">
                      <button className="button" type="submit" disabled={pending || editName.trim().length === 0}>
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
                      <strong>{card.name}</strong>
                      <p>
                        {card.group_name} · {card.rarity}★{card.image_url ? '' : ' · no image'}
                      </p>
                    </div>
                    <div className="catalog-actions">
                      <button className="button secondary" type="button" disabled={pending} onClick={() => startEdit(card)}>
                        Edit
                      </button>
                      <button className="button secondary" type="button" disabled={pending} onClick={() => void onDelete(card.id)}>
                        Remove
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
          )}
        </>
      ) : null}
    </div>
  )
}
