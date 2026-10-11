import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { buyMarketCard, buyShopPack, fetchShop, messageFromError } from '../lib/api.ts'
import { SHOP_PACK_STOCK } from '../lib/game.ts'
import type { PackTier, Pull, ShopState } from '../types.ts'

const TIER_LABEL: Record<PackTier, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  legendary: 'Legendary',
}

const TIER_COPY: Record<PackTier, string> = {
  common: 'The lowest odds. Higher stars are rare.',
  uncommon: 'A step up from common, still weighted toward lower stars.',
  rare: '3★ and 4★ show up much more often.',
  legendary: 'The best chance at 4★ cards. A 5★ card is never inside.',
}

export function ShopPage() {
  const { player, cards, refresh } = useAlbum()
  const [shop, setShop] = useState<ShopState | null>(null)
  const [pulls, setPulls] = useState<Pull[] | null>(null)
  const [openedTier, setOpenedTier] = useState<PackTier | null>(null)
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchShop()
      .then((next) => {
        if (!cancelled) setShop(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFromError(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function reloadShop() {
    setShop(await fetchShop())
  }

  async function onBuyPack(tier: PackTier) {
    setPending(tier)
    setError(null)
    setNotice(null)
    try {
      const result = await buyShopPack(tier)
      setPulls(result.pulls)
      setOpenedTier(result.tier)
      await Promise.all([refresh(), reloadShop()])
      setNotice(`${TIER_LABEL[result.tier]} pack opened.`)
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(null)
    }
  }

  async function onBuyListing(listingId: string) {
    setPending(listingId)
    setError(null)
    setNotice(null)
    try {
      const bought = await buyMarketCard(listingId)
      await Promise.all([refresh(), reloadShop()])
      setNotice(bought.duplicate ? `${bought.name} was already in the album. Another copy was added.` : `${bought.name} is in the album.`)
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(null)
    }
  }

  return (
    <div className="page">
      <p className="eyebrow">Shop</p>
      <div className="page-head">
        <div>
          <h1>Packs and the market</h1>
          <p className="lede">
            Each tier restocks to {SHOP_PACK_STOCK} for you at midnight UTC. The market is shared: a card stays up until any player buys it, then a new board appears tomorrow.
          </p>
        </div>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {error ? <p className="banner">{error}</p> : null}
      {notice ? <p className="notice">{notice}</p> : null}
      {!shop && !error ? <p className="lede">Opening the shop…</p> : null}

      {shop ? (
        <section className="pack-shop">
          <h2>Pack shop</h2>
          <p className="lede">Five cards in every pack. None of them are 5★. A duplicate still pays a little stardust.</p>
          <ul className="tier-list">
            {shop.packs.map((pack) => {
              const soldOut = pack.stockLeft <= 0
              const short = player.stardust < pack.price
              return (
                <li key={pack.tier} className={`tier-row${pack.tier === 'legendary' ? ' legendary' : ''}`}>
                  <div>
                    <h3>{TIER_LABEL[pack.tier]}</h3>
                    <p>{TIER_COPY[pack.tier]}</p>
                    <p className="odds">
                      {pack.odds.map((odd) => `${odd.rarity}★ ${odd.percent}%`).join(' · ')}
                      {' · '}
                      {pack.stockLeft} of {SHOP_PACK_STOCK} left
                    </p>
                  </div>
                  <button
                    className="button"
                    type="button"
                    disabled={pending !== null || soldOut || short}
                    onClick={() => void onBuyPack(pack.tier)}
                  >
                    {pending === pack.tier
                      ? 'Opening…'
                      : soldOut
                        ? 'Sold out today'
                        : short
                          ? `Need ${pack.price} dust`
                          : `Buy for ${pack.price} dust`}
                  </button>
                </li>
              )
            })}
          </ul>
          {pulls && openedTier ? (
            <ol className="pulls">
              {pulls.map((pull, index) => (
                <li key={`${pull.card_id}-${index}`} style={{ animationDelay: `${index * 80}ms` }}>
                  <CardFace
                    name={pull.name}
                    groupName={pull.group_name}
                    rarity={pull.rarity}
                    accent={pull.accent}
                    imageUrl={cards.find((card) => card.id === pull.card_id)?.image_url}
                    badge={pull.duplicate ? `Duplicate +${pull.stardust_gained}` : 'New'}
                    tone={pull.duplicate ? 'dupe' : 'fresh'}
                  />
                </li>
              ))}
            </ol>
          ) : null}
        </section>
      ) : null}

      {shop ? (
        <section className="shop-section">
          <h2>Marketplace</h2>
          <p className="lede">Random 1★–4★ cards, each with a random price. Buying one adds it to your album.</p>
          {shop.listings.length === 0 ? (
            <p className="lede">Nothing is listed. The catalog needs 1★–4★ cards before the board can fill.</p>
          ) : (
            <ul className="shop-grid">
              {shop.listings.map((listing) => {
                const short = player.stardust < listing.price
                return (
                  <li key={listing.id} className={`listing${listing.sold ? ' sold' : ''}`}>
                    <CardFace
                      name={listing.name}
                      groupName={listing.groupName}
                      rarity={listing.rarity}
                      accent={listing.accent}
                      imageUrl={listing.imageUrl}
                      locked={listing.sold}
                    />
                    {listing.sold ? (
                      <p className="quiet">{listing.buyerName ? `Sold to ${listing.buyerName}` : 'Sold'}</p>
                    ) : (
                      <button
                        className="button secondary"
                        type="button"
                        disabled={pending !== null || short}
                        onClick={() => void onBuyListing(listing.id)}
                      >
                        {pending === listing.id ? 'Buying…' : short ? `Need ${listing.price} dust` : `Buy for ${listing.price} dust`}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  )
}
