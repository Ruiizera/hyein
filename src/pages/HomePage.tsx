import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useAlbum } from '../context/album-context.ts'
import { PACKS_PER_DAY, packsLeft } from '../lib/game.ts'

export function HomePage() {
  const { player, groups } = useAlbum()
  const left = packsLeft(player)

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <p className="eyebrow">Today</p>
          <h1>{left} of {PACKS_PER_DAY} packs left</h1>
          <p className="lede">
            Packs reset at midnight UTC. Duplicates become stardust you can spend on a missing card, a shop pack, or a market listing.
          </p>
        </div>
        <div className="actions">
          {left > 0 ? (
            <Link className="button" to="/pack">
              Open a pack
            </Link>
          ) : (
            <button className="button" type="button" disabled>
              No packs left today
            </button>
          )}
          <Link className="button secondary" to="/shop">
            Shop
          </Link>
          <Link className="button secondary" to="/trivia">
            Trivia
          </Link>
          <Link className="button secondary" to="/work">
            Work
          </Link>
          <Link className="button secondary" to="/quests">
            Quests
          </Link>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="banner">The card catalog is empty. Run supabase/migrations/001_init.sql in the Supabase SQL editor.</p>
      ) : (
        <ul className="group-list">
          {groups.map((group) => {
            const width = group.total === 0 ? 0 : (group.ownedCount / group.total) * 100
            return (
              <li key={group.id} className="group-row" style={{ '--accent': group.accent } as CSSProperties}>
                <div>
                  <h2>{group.name}</h2>
                  <p>
                    {group.ownedCount}/{group.total} collected
                    {group.legendaryOwned ? ' · legendary claimed' : group.claimReady ? ' · choose a legendary' : ''}
                  </p>
                  <div
                    className="meter"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={group.total}
                    aria-valuenow={group.ownedCount}
                    aria-label={`${group.name} album progress`}
                  >
                    <span style={{ width: `${width}%` }} />
                  </div>
                </div>
                <Link className="button secondary" to={`/album/${group.id}`}>
                  View album
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
