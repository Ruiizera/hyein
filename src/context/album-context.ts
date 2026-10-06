import { createContext, useContext } from 'react'
import type { AdminStatus } from '../lib/api.ts'
import type { GroupAlbum } from '../lib/game.ts'
import type { Card, Player } from '../types.ts'

export type AlbumContextValue = {
  player: Player
  cards: Card[]
  owned: Map<string, number>
  groups: GroupAlbum[]
  admin: AdminStatus
  refresh: () => Promise<void>
  switchPlayer: () => Promise<void>
}

export const AlbumContext = createContext<AlbumContextValue | null>(null)

export function useAlbum(): AlbumContextValue {
  const value = useContext(AlbumContext)
  if (!value) throw new Error('useAlbum must be used inside the album')
  return value
}
