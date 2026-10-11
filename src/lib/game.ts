import type { Card, Player } from '../types.ts'

export const PACKS_PER_DAY = 3
export const SHOP_PACK_STOCK = 5

// Keep the dust range and cooldown in sync with answer_trivia in supabase/migrations/005_trivia.sql.
export const TRIVIA_COOLDOWN_SECONDS = 5 * 60
export const TRIVIA_DUST_MIN = 5
export const TRIVIA_DUST_MAX = 25

// Keep these costs in sync with craft_card in supabase/migrations/001_init.sql.
export const CRAFT_COST: Record<number, number> = {
  1: 10,
  2: 25,
  3: 60,
  4: 150,
}

export type GroupAlbum = {
  id: string
  name: string
  accent: string
  cards: Card[]
  ownedCount: number
  total: number
  legendaryOwned: boolean
  claimReady: boolean
}

export function utcToday(): string {
  return new Date().toISOString().slice(0, 10)
}

export function packsLeft(player: Player): number {
  const opened = player.packs_reset_on < utcToday() ? 0 : player.packs_opened_today
  return Math.max(0, PACKS_PER_DAY - opened)
}

export function craftCost(rarity: number): number | null {
  return CRAFT_COST[rarity] ?? null
}

export function monogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0].slice(0, 1)}${words[1].slice(0, 1)}`.toUpperCase()
}

export function buildGroups(cards: Card[], owned: Map<string, number>): GroupAlbum[] {
  const map = new Map<string, GroupAlbum>()

  for (const card of cards) {
    let group = map.get(card.group_id)
    if (!group) {
      group = {
        id: card.group_id,
        name: card.group_name,
        accent: card.accent,
        cards: [],
        ownedCount: 0,
        total: 0,
        legendaryOwned: false,
        claimReady: false,
      }
      map.set(card.group_id, group)
    }
    if (card.rarity === 5) group.accent = card.accent
    group.cards.push(card)
  }

  for (const group of map.values()) {
    const setCards = group.cards.filter((card) => card.rarity < 5)
    const legendary = group.cards.find((card) => card.rarity === 5)
    group.total = setCards.length
    group.ownedCount = setCards.filter((card) => (owned.get(card.id) ?? 0) > 0).length
    group.legendaryOwned = legendary ? (owned.get(legendary.id) ?? 0) > 0 : false
    group.claimReady =
      group.total > 0 && group.ownedCount === group.total && !group.legendaryOwned && Boolean(legendary)
    group.cards.sort((a, b) => a.rarity - b.rarity || a.name.localeCompare(b.name))
  }

  return [...map.values()]
}
