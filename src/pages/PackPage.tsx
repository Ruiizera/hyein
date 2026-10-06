import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CardFace } from '../components/CardFace.tsx'
import { useAlbum } from '../context/album-context.ts'
import { messageFromError, openPack } from '../lib/api.ts'
import { PACKS_PER_DAY, packsLeft } from '../lib/game.ts'
import type { PackResult } from '../types.ts'

export function PackPage() {
  const { player, cards, refresh } = useAlbum()
  const [result, setResult] = useState<PackResult | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const left = result?.packs_left ?? packsLeft(player)

  async function onOpen() {
    setPending(true)
    setError(null)
    try {
      const next = await openPack()
      setResult(next)
      await refresh()
    } catch (caught) {
      setError(messageFromError(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="page">
      <p className="eyebrow">Pack</p>
      <h1>Five cards, no legendaries.</h1>
      <p className="lede">
        {left} of {PACKS_PER_DAY} packs left today. A duplicate pays stardust instead of a new slot.
      </p>
      {error ? <p className="banner">{error}</p> : null}
      <div className="actions">
        <button className="button" type="button" disabled={pending || left <= 0} onClick={() => void onOpen()}>
          {pending ? 'Opening…' : left <= 0 ? 'No packs left today' : 'Open pack'}
        </button>
        <Link className="button secondary" to="/">
          Back home
        </Link>
      </div>
      {result ? (
        <ol className="pulls">
          {result.pulls.map((pull, index) => (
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
      ) : (
        <div className="pack-stack" aria-hidden="true" />
      )}
    </div>
  )
}
