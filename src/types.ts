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

export type PackTier = 'common' | 'uncommon' | 'rare' | 'legendary'

export type ShopPack = {
  tier: PackTier
  price: number
  stockLeft: number
  odds: { rarity: number; percent: number }[]
}

export type MarketListing = {
  id: string
  cardId: string
  name: string
  rarity: number
  groupName: string
  accent: string
  imageUrl: string | null
  price: number
  sold: boolean
  buyerName: string | null
}

export type ShopState = {
  packs: ShopPack[]
  listings: MarketListing[]
}

export type ShopPackResult = {
  stardust: number
  tier: PackTier
  stockLeft: number
  pulls: Pull[]
}

export type TriviaQuestion = {
  id: string
  prompt: string
  choices: string[]
}

export type TriviaAdminQuestion = TriviaQuestion & {
  answerIndex: number
}

export type TriviaState = {
  readyAt: string
  secondsLeft: number
  question: TriviaQuestion | null
}

export type TriviaResult = {
  correct: boolean
  dustGained: number
  stardust: number
  readyAt: string
  secondsLeft: number
  answer: string
}

export type WorkState = {
  readyAt: string
  secondsLeft: number
}

export type WorkResult = {
  dustGained: number
  stardust: number
  readyAt: string
  secondsLeft: number
  pull: Pull
}

export type QuestKind = 'work' | 'trivia' | 'buy_card' | 'buy_pack'

export type QuestReward = 'dust' | 'card' | 'both'

export type Quest = {
  id: string
  kind: QuestKind
  goal: number
  progress: number
  reward: QuestReward
  claimed: boolean
}

export type QuestClaim = {
  dustGained: number
  stardust: number
  pull: Pull | null
}

export type QuestBoard = {
  quests: Quest[]
  dailyClaimed: boolean
}
