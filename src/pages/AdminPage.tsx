import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import {
  becomeAdmin,
  createCard,
  deleteCard,
  fetchAdminRequests,
  fetchPlayers,
  grantCard,
  messageFromError,
  revokeCard,
  requestAdmin,
  reviewAdminRequest,
  updateCard,
  type AdminRequest,
} from '../lib/api.ts'
import { packsLeft } from '../lib/game.ts'
import type { Card, ListedCard, ListedPlayer } from '../types.ts'

function catalogByGroup(catalog: Card[]): Array<[string, Card[]]> {
  const map = new Map<string, Card[]>()
  for (const card of catalog) {
    const group = map.get(card.group_name) ?? []
    group.push(card)
    map.set(card.group_name, group)
  }
  for (const group of map.values()) {
    group.sort((a, b) => a.rarity - b.rarity || a.name.localeCompare(b.name))
  }
  return [...map.entries()]
}

function cardsByGroup(owned: ListedCard[]): Array<[string, ListedCard[]]> {
  const map = new Map<string, ListedCard[]>()
  for (const card of owned) {
    const group = map.get(card.groupName) ?? []
    group.push(card)
    map.set(card.groupName, group)
  }
  return [...map.entries()]
}

function PlayerCards({
  cards,
  removingId,
  locked,
  onRemove,
}: {
  cards: ListedCard[]
  removingId: string | null
  locked: boolean
  onRemove: (card: ListedCard) => void
}) {
  if (cards.length === 0) return <p>No cards yet.</p>
  return (
    <div className="player-cards">
      {cardsByGroup(cards).map(([groupName, groupCards]) => (
        <div key={groupName}>
          <p className="player-group">{groupName}</p>
          <ul className="card-grid">
            {groupCards.map((card) => (
              <li key={card.id} className="slot">
                <CardFace
                  name={card.name}
                  groupName={card.groupName}
                  rarity={card.rarity}
                  accent={card.accent}
                  imageUrl={card.imageUrl}
                  count={card.count}
                />
                <button
                  className="button secondary"
                  type="button"
                  disabled={locked}
                  onClick={() => onRemove(card)}
                >
                  {removingId === card.id ? 'Removing…' : card.count > 1 ? 'Remove one' : 'Remove'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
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
  const { cards, admin, player, refresh } = useAlbum()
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
  const [players, setPlayers] = useState<ListedPlayer[] | null>(null)
  const [playersError, setPlayersError] = useState<string | null>(null)
  const [openPlayerId, setOpenPlayerId] = useState<string | null>(null)
  const [grantCardId, setGrantCardId] = useState(cards[0]?.id ?? '')
  const [grantingId, setGrantingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editGroupId, setEditGroupId] = useState('')
  const [editNewGroup, setEditNewGroup] = useState('')
  const [editName, setEditName] = useState('')
  const [editRarity, setEditRarity] = useState(1)
  const [editAccent, setEditAccent] = useState('#f0a7c0')
  const [editFile, setEditFile] = useState<File | null>(null)
  const [tab, setTab] = useState<'cards' | 'requests'>(admin.isAdmin ? 'cards' : 'requests')
  const [requests, setRequests] = useState<AdminRequest[]>([])
  const [requestsError, setRequestsError] = useState<string | null>(null)
  const [loadingRequests, setLoadingRequests] = useState(false)

  useEffect(() => {
    if (!admin.isAdmin) return
    let cancelled = false
    void fetchPlayers()
      .then((rows) => {
        if (!cancelled) setPlayers(rows)
      })
      .catch((caught) => {
        if (!cancelled) setPlayersError(messageFromError(caught))
      })
    return () => {
      cancelled = true
    }
  }, [admin.isAdmin])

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

  async function onGrant(event: FormEvent<HTMLFormElement>, person: ListedPlayer) {
    event.preventDefault()
    if (!grantCardId) return
    const owned = person.cards.some((card) => card.id === grantCardId)
    setGrantingId(person.id)
    setError(null)
    setNotice(null)
    try {
      await grantCard(person.id, grantCardId)
      setPlayers(await fetchPlayers())
      if (person.id === player.id) await refresh()
      setNotice(owned ? 'Added another copy.' : 'Card added to their collection.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setGrantingId(null)
    }
  }

  async function onRemove(person: ListedPlayer, card: ListedCard) {
    const lastCopy = card.count <= 1
    const message = lastCopy
      ? `Remove ${card.name} from ${person.display_name}'s album?`
      : `Remove one copy of ${card.name} from ${person.display_name}'s album?`
    if (!window.confirm(message)) return
    setRemovingId(card.id)
    setError(null)
    setNotice(null)
    try {
      await revokeCard(person.id, card.id)
      setPlayers(await fetchPlayers())
      if (person.id === player.id) await refresh()
      setNotice(lastCopy ? 'Card removed from their collection.' : 'Removed one copy.')
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setRemovingId(null)
    }
  }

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
          <h1>{tab === 'cards' ? 'Cards' : 'Requests'}</h1>
          <p className="lede">
            {tab === 'cards'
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

      {tab === 'cards' && admin.isAdmin ? (
        <>
          <section className="players-panel">
            <h2>Players</h2>
            <p className="lede">
              {playersError
                ? 'The player list is not available yet.'
                : players
                  ? `${players.length} ${players.length === 1 ? 'album' : 'albums'}`
                  : 'Loading players…'}
            </p>
            {playersError ? <p className="banner">{playersError}</p> : null}
            {players ? (
              <ul className="catalog-list">
                {players.map((person) => {
                  const open = openPlayerId === person.id
                  return (
                    <li key={person.id} className="player-entry">
                      <button
                        className="player-toggle"
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenPlayerId(open ? null : person.id)}
                      >
                        <span className="player-summary">
                          <strong>
                            {person.display_name}
                            {person.id === player.id ? ' · you' : ''}
                            {person.isAdmin ? ' · admin' : ''}
                          </strong>
                          <span>
                            {person.cardsOwned} / {cards.length} cards · {person.stardust} stardust · {packsLeft(person)}{' '}
                            packs left
                          </span>
                        </span>
                        <span>{open ? 'Hide cards' : 'Show cards'}</span>
                      </button>
                      {open ? (
                        <>
                          <form className="grant-form" onSubmit={(event) => void onGrant(event, person)}>
                            <label htmlFor={`grant-${person.id}`}>Add a card</label>
                            <select
                              id={`grant-${person.id}`}
                              value={grantCardId}
                              onChange={(event) => setGrantCardId(event.target.value)}
                            >
                              {catalogByGroup(cards).map(([groupName, groupCards]) => (
                                <optgroup key={groupName} label={groupName}>
                                  {groupCards.map((card) => (
                                    <option key={card.id} value={card.id}>
                                      {card.name} · {card.rarity}★
                                      {person.cards.some((owned) => owned.id === card.id) ? ' · owned' : ''}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                            <button
                              className="button"
                              type="submit"
                              disabled={grantingId !== null || removingId !== null || grantCardId.length === 0}
                            >
                              {grantingId === person.id ? 'Adding…' : 'Add to collection'}
                            </button>
                          </form>
                          <PlayerCards
                            cards={person.cards}
                            removingId={removingId}
                            locked={removingId !== null || grantingId !== null}
                            onRemove={(card) => void onRemove(person, card)}
                          />
                        </>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </section>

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

          <ul className="catalog-list">
            {cards.map((card) => (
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
        </>
      ) : null}
    </div>
  )
}
