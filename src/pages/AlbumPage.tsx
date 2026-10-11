import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { claimLegendary, craftCard, messageFromError } from '../lib/api.ts'
import { craftCost } from '../lib/game.ts'

const RARITIES = [1, 2, 3, 4, 5]

export function AlbumPage() {
  const { groupId } = useParams()
  const { groups, owned, player, refresh } = useAlbum()
  const group = groups.find((entry) => entry.id === groupId)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!group) {
    return (
      <div className="page">
        <h1>That group is not in the catalog.</h1>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
    )
  }

  const missing = group.total - group.ownedCount
  const legendaries = group.cards.filter((card) => card.rarity === 5)
  const severalLegendaries = legendaries.length > 1

  async function onCraft(cardId: string) {
    setPendingId(cardId)
    setError(null)
    try {
      await craftCard(cardId)
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPendingId(null)
    }
  }

  async function onClaim(cardId: string) {
    setPendingId(cardId)
    setError(null)
    try {
      await claimLegendary(cardId)
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPendingId(null)
    }
  }

  return (
    <div className="page">
      <p className="eyebrow">{group.name}</p>
      <div className="page-head">
        <div>
          <h1>
            {group.legendaryOwned
              ? 'Legendary claimed'
              : `${group.ownedCount}/${group.total} toward a legendary`}
          </h1>
          <p className="lede">
            {group.legendaryOwned
              ? 'The 5★ you chose is in this album. One of each 1★–4★ card was spent to claim it.'
              : group.claimReady
                ? severalLegendaries
                  ? 'Every 1★–4★ card is here. Choose one legendary. The set is spent.'
                  : 'Every 1★–4★ card is here. Claim the legendary and the set is spent.'
                : `${missing} card${missing === 1 ? '' : 's'} still missing from 1★–4★.`}
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}

      {RARITIES.map((rarity) => {
        const row = group.cards.filter((card) => card.rarity === rarity)
        if (row.length === 0) return null
        return (
          <section key={rarity} className="rarity-row">
            <h2>{'★'.repeat(rarity)}</h2>
            {rarity === 5 && !group.legendaryOwned ? (
              <div className="claim-row">
                <p>
                  {group.claimReady
                    ? severalLegendaries
                      ? 'The set is complete. Pick one 5★ card. Claiming spends one of each 1★–4★ card. Extra copies stay.'
                      : 'The set is complete. Claiming spends one of each 1★–4★ card. Extra copies stay.'
                    : severalLegendaries
                      ? 'These cards are not in packs. Complete 1★–4★ to choose one. The set is spent when you do.'
                      : 'This card is not in packs. Complete 1★–4★ to claim it. The set is spent when you do.'}
                </p>
                {group.claimReady ? null : (
                  <button className="button" type="button" disabled>
                    {severalLegendaries ? 'Choose a legendary' : 'Spend set for legendary'}
                  </button>
                )}
              </div>
            ) : null}
            <ul className="card-grid">
              {row.map((card) => {
                const count = owned.get(card.id) ?? 0
                const ownedCard = count > 0
                const cost = craftCost(card.rarity)
                const canCraft = !ownedCard && cost !== null
                return (
                  <li key={card.id} className="slot">
                    <CardFace
                      name={card.name}
                      groupName={card.group_name}
                      rarity={card.rarity}
                      accent={card.accent}
                      imageUrl={card.image_url}
                      locked={!ownedCard}
                      count={count}
                    />
                    {canCraft ? (
                      <button
                        className="button secondary"
                        type="button"
                        disabled={player.stardust < cost || pendingId !== null}
                        onClick={() => void onCraft(card.id)}
                      >
                        {pendingId === card.id
                          ? 'Crafting…'
                          : player.stardust < cost
                            ? `Need ${cost} dust`
                            : `Craft for ${cost} dust`}
                      </button>
                    ) : null}
                    {card.rarity === 5 && group.claimReady ? (
                      <button
                        className="button"
                        type="button"
                        disabled={pendingId !== null}
                        onClick={() => void onClaim(card.id)}
                      >
                        {pendingId === card.id ? 'Claiming…' : severalLegendaries ? 'Choose this' : 'Claim legendary'}
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
