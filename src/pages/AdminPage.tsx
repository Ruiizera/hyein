import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { becomeAdmin, createCard, deleteCard, fetchPlayers, grantCard, messageFromError, replaceCardImage } from '../lib/api.ts'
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

function PlayerCards({ cards }: { cards: ListedCard[] }) {
  if (cards.length === 0) return <p>No cards yet.</p>
  return (
    <div className="player-cards">
      {cardsByGroup(cards).map(([groupName, groupCards]) => (
        <div key={groupName}>
          <p className="player-group">{groupName}</p>
          <ul className="card-grid">
            {groupCards.map((card) => (
              <li key={card.id}>
                <CardFace
                  name={card.name}
                  groupName={card.groupName}
                  rarity={card.rarity}
                  accent={card.accent}
                  imageUrl={card.imageUrl}
                  count={card.count}
                />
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
          <h1>Add cards</h1>
          <p className="lede">Upload a picture, pick the group and the star level, and the card joins the album.</p>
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
        <p className="lede">Only the album admin can add cards.</p>
      ) : null}

      {admin.isAdmin ? (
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
                            <button className="button" type="submit" disabled={grantingId !== null || grantCardId.length === 0}>
                              {grantingId === person.id ? 'Adding…' : 'Add to collection'}
                            </button>
                          </form>
                          <PlayerCards cards={person.cards} />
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
        </>
      ) : null}
    </div>
  )
}
