export type Card = {
  id: string
  group_id: string
  group_name: string
  name: string
  rarity: number
  accent: string
  image_url: string | null
}

export type Player = {
  id: string
  display_name: string
  stardust: number
  packs_opened_today: number
  packs_reset_on: string
}

export type ListedCard = {
  id: string
  name: string
  groupName: string
  rarity: number
  accent: string
  imageUrl: string | null
  count: number
}

export type ListedPlayer = Player & {
  cardsOwned: number
  isAdmin: boolean
  cards: ListedCard[]
}

export type OwnedCard = {
  card_id: string
  count: number
}

export type Pull = {
  card_id: string
  name: string
  rarity: number
  group_id: string
  group_name: string
  accent: string
  duplicate: boolean
  stardust_gained: number
}

export type PackResult = {
  stardust: number
  packs_left: number
  pulls: Pull[]
}
