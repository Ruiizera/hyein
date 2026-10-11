import type { Card, Player, QuestKind, QuestReward } from '../types.ts'

export const PACKS_PER_DAY = 3
export const SHOP_PACK_STOCK = 5

// Keep the dust range and cooldown in sync with answer_trivia in supabase/migrations/005_trivia.sql.
export const TRIVIA_COOLDOWN_SECONDS = 5 * 60
export const TRIVIA_DUST_MIN = 50
export const TRIVIA_DUST_MAX = 100

// Keep the dust range and cooldown in sync with do_work in supabase/migrations/007_work.sql.
export const WORK_COOLDOWN_SECONDS = 10 * 60
export const WORK_DUST_MIN = 50
export const WORK_DUST_MAX = 200

// Keep the dust range in sync with claim_quest in supabase/migrations/010_quests.sql.
export const QUEST_DUST_MIN = 60
export const QUEST_DUST_MAX = 300

// Keep the dust range in sync with claim_daily in supabase/migrations/011_daily.sql.
export const DAILY_DUST_MIN = 100
export const DAILY_DUST_MAX = 200

export function questTitle(kind: QuestKind, goal: number): string {
  if (kind === 'work') return `Work ${goal} times`
  if (kind === 'trivia') return `Answer trivia ${goal} times`
  if (kind === 'buy_card') return 'Buy a card'
  return 'Buy a pack'
}

export function questRewardLabel(reward: QuestReward): string {
  const dust = `${QUEST_DUST_MIN}–${QUEST_DUST_MAX} dust`
  if (reward === 'dust') return dust
  if (reward === 'card') return 'a random 1★–4★ card'
  return `a random 1★–4★ card and ${dust}`
}

export function questPath(kind: QuestKind): string {
  if (kind === 'work') return '/work'
  if (kind === 'trivia') return '/trivia'
  return '/shop'
}

export const WORK_PHRASES = [
  'You worked your ass off for that money.',
  'Clocked in broke. Clocked out slightly less broke.',
  'The shift was nasty. The dust was not.',
  'You hauled boxes until your spine filed a complaint.',
  'Overtime, no boss, one card. Take it.',
  'You smiled at strangers and pocketed the dust after.',
  'Rent energy. Album results.',
  'You stayed one more hour and the hour paid you back.',
  'Mop water, sore feet, a card in the pocket.',
  'The uniform itched. The payout did not.',
  'You worked until the playlist looped twice.',
  'Someone yelled your name. You kept your head down and finished the shift.',
  'Break was three minutes. The card was worth it.',
  'You carried the heavy crate. The crate carried a card.',
  'Double shift. Single card. Still a win.',
  'Tips were suspicious. Dust was honest.',
  'You clocked out like the leaderboard was watching.',
  'Hands dirty. Binder louder.',
  'No day off. Just dust and a new face in the album.',
  'You hustled like the lights were about to cut.',
  'The manager said smile. You smiled, then took the card.',
  'Another shift in the glitter mines.',
  'You worked like the comeback was tomorrow.',
  'Sweat first. Stars second.',
  'The floor was chaos. Your pocket was not.',
  'You lost the argument with the schedule. The dust still showed up.',
  'Closed the store. Opened the binder.',
  'That shift should have been illegal. You got a card anyway.',
]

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
    const legendaries = group.cards.filter((card) => card.rarity === 5)
    group.total = setCards.length
    group.ownedCount = setCards.filter((card) => (owned.get(card.id) ?? 0) > 0).length
    group.legendaryOwned = legendaries.some((card) => (owned.get(card.id) ?? 0) > 0)
    group.claimReady =
      group.total > 0 && group.ownedCount === group.total && !group.legendaryOwned && legendaries.length > 0
    group.cards.sort((a, b) => a.rarity - b.rarity || a.name.localeCompare(b.name))
  }

  return [...map.values()]
}
