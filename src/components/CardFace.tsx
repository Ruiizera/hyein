import type { CSSProperties } from 'react'
import { monogram } from '../lib/game.ts'

type CardFaceProps = {
  name: string
  groupName: string
  rarity: number
  accent: string
  locked?: boolean
  count?: number
  badge?: string
  tone?: 'fresh' | 'dupe'
  imageUrl?: string | null
}

export function CardFace({
  name,
  groupName,
  rarity,
  accent,
  locked = false,
  count,
  badge,
  tone,
  imageUrl,
}: CardFaceProps) {
  const stars = '★'.repeat(Math.max(0, rarity))
  return (
    <article
      className={`card rarity-${rarity}${locked ? ' locked' : ''}`}
      style={{ '--accent': accent } as CSSProperties}
      aria-label={`${name}, ${rarity} star${locked ? ', locked' : ''}`}
    >
      <p className="stars" aria-hidden="true">
        {stars}
      </p>
      <div className="photo" aria-hidden="true">
        {imageUrl ? <img src={imageUrl} alt="" /> : <span>{monogram(name)}</span>}
      </div>
      <div className="card-footer">
        <h3 className="card-name">{name}</h3>
        <p className="card-group">{groupName}</p>
      </div>
      {count && count > 1 ? <span className="count">×{count}</span> : null}
      {badge ? <p className={`badge${tone ? ` ${tone}` : ''}`}>{badge}</p> : null}
    </article>
  )
}
