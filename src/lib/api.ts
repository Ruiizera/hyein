import type {
  Card,
  MarketListing,
  OwnedCard,
  PackResult,
  PackTier,
  Player,
  Pull,
  ShopPack,
  ShopPackResult,
  ShopState,
  TriviaAdminQuestion,
  TriviaQuestion,
  TriviaResult,
  TriviaState,
  Quest,
  QuestBoard,
  QuestClaim,
  QuestKind,
  QuestReward,
  WorkResult,
  WorkState,
} from '../types.ts'

export type AdminRequestStatus = 'pending' | 'denied'

export type AdminStatus = {
  isAdmin: boolean
  hasAdmin: boolean
  ready: boolean
  requestsReady: boolean
  requestStatus: AdminRequestStatus | null
  pendingCount: number
}

export type AdminRequest = {
  id: string
  displayName: string
  createdAt: string
}

export type PlayerListEntry = {
  id: string
  displayName: string
  stardust: number
  isAdmin: boolean
}

export type PlayerAlbumCard = {
  cardId: string
  name: string
  groupName: string
  rarity: number
  count: number
}

const emptyAdmin: AdminStatus = {
  isAdmin: false,
  hasAdmin: false,
  ready: false,
  requestsReady: false,
  requestStatus: null,
  pendingCount: 0,
}
import { getSupabase } from './supabase.ts'

type PlayerRow = {
  id: string
  display_name: string
  stardust: number
  packs_opened_today: number
  packs_reset_on: string
}

export function messageFromError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return 'Something went wrong'
}

function withCatalogHint(message: string): string {
  if (/relation|schema cache|permission|cards/i.test(message)) {
    return `${message} Run supabase/migrations/001_init.sql in the Supabase SQL editor.`
  }
  return message
}

function asPlayer(row: PlayerRow): Player {
  return {
    id: row.id,
    display_name: row.display_name,
    stardust: row.stardust,
    packs_opened_today: row.packs_opened_today,
    packs_reset_on: row.packs_reset_on.slice(0, 10),
  }
}

export async function findPlayer(): Promise<Player | null> {
  const supabase = getSupabase()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new Error(sessionError.message)
  if (!sessionData.session) return null

  const { data, error } = await supabase.from('players').select('*').maybeSingle()
  if (error) throw new Error(withCatalogHint(error.message))
  return data ? asPlayer(data as PlayerRow) : null
}

function requireEmail(email: string): string {
  const value = email.trim().toLowerCase()
  if (!value.includes('@') || value.startsWith('@') || value.endsWith('@') || value.length > 254) {
    throw new Error('Enter a valid email')
  }
  return value
}

function requirePassword(password: string): string {
  if (password.length < 6) throw new Error('Use a password of at least 6 characters')
  return password
}

function requireName(displayName: string): string {
  const name = displayName.trim()
  if (name.length < 1 || name.length > 24) throw new Error('Use a name between 1 and 24 characters')
  return name
}

async function insertPlayer(userId: string, displayName: string): Promise<void> {
  const { error } = await getSupabase().from('players').insert({
    id: userId,
    display_name: requireName(displayName),
  })
  if (!error) return
  if (error.code === '23505') {
    if (/display_name/i.test(error.message)) throw new Error('That name is already used. Pick another.')
    throw new Error('This account already has an album. Sign in instead.')
  }
  throw new Error(withCatalogHint(error.message))
}

export async function signUpAlbum(email: string, password: string, displayName: string): Promise<void> {
  const supabase = getSupabase()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new Error(sessionError.message)

  let userId = sessionData.session?.user.id
  if (!userId) {
    const signedUp = await supabase.auth.signUp({
      email: requireEmail(email),
      password: requirePassword(password),
    })
    if (signedUp.error) {
      if (/already registered/i.test(signedUp.error.message)) {
        throw new Error('That email already has an album. Sign in instead.')
      }
      throw new Error(signedUp.error.message)
    }
    userId = signedUp.data.session?.user.id
    if (!userId) {
      throw new Error(
        'Confirm email is still on. In Supabase, open Authentication → Sign In / Providers → Email and turn off Confirm email. If this email was already created, delete that user under Authentication → Users, then try again.',
      )
    }
  }

  await insertPlayer(userId, displayName)
}

export async function signInAlbum(email: string, password: string): Promise<void> {
  const supabase = getSupabase()
  const signedIn = await supabase.auth.signInWithPassword({
    email: requireEmail(email),
    password: requirePassword(password),
  })
  if (signedIn.error) throw new Error(signedIn.error.message)
  const player = await findPlayer()
  if (!player) throw new Error('This account has no album yet. Create one with a name.')
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await getSupabase().auth.resetPasswordForEmail(requireEmail(email), {
    redirectTo: `${window.location.origin}/reset-password`,
  })
  if (error) throw new Error(error.message)
}

export async function updatePassword(password: string): Promise<void> {
  const { error } = await getSupabase().auth.updateUser({
    password: requirePassword(password),
  })
  if (error) throw new Error(error.message)
}

const CARD_COLUMNS = 'id, group_id, group_name, name, rarity, accent, image_url'

function asCard(row: Partial<Card> & Pick<Card, 'id' | 'group_id' | 'group_name' | 'name' | 'rarity' | 'accent'>): Card {
  return {
    id: row.id,
    group_id: row.group_id,
    group_name: row.group_name,
    name: row.name,
    rarity: row.rarity,
    accent: row.accent,
    image_url: row.image_url ?? null,
  }
}

function asRequestStatus(value: unknown): AdminRequestStatus | null {
  if (value === 'pending' || value === 'denied') return value
  return null
}

export async function fetchAdminStatus(): Promise<AdminStatus> {
  const { data, error } = await getSupabase().rpc('admin_status')
  if (error || !data || typeof data !== 'object') return emptyAdmin
  const row = data as {
    is_admin?: boolean
    has_admin?: boolean
    request_status?: unknown
    pending_count?: unknown
  }
  return {
    isAdmin: row.is_admin === true,
    hasAdmin: row.has_admin === true,
    ready: true,
    requestsReady: 'pending_count' in row,
    requestStatus: asRequestStatus(row.request_status),
    pendingCount: typeof row.pending_count === 'number' ? row.pending_count : 0,
  }
}

export async function becomeAdmin(): Promise<void> {
  const { error } = await getSupabase().rpc('become_admin')
  if (error) throw new Error(error.message)
}

export async function requestAdmin(): Promise<void> {
  const { error } = await getSupabase().rpc('request_admin')
  if (error) throw new Error(error.message)
}

export async function fetchAdminRequests(): Promise<AdminRequest[]> {
  const { data, error } = await getSupabase().rpc('list_admin_requests')
  if (error) throw new Error(error.message)
  if (!Array.isArray(data)) return []
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return []
    const item = row as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.display_name !== 'string') return []
    return [
      {
        id: item.id,
        displayName: item.display_name,
        createdAt: typeof item.created_at === 'string' ? item.created_at : '',
      },
    ]
  })
}

export async function fetchPlayers(): Promise<PlayerListEntry[]> {
  const { data, error } = await getSupabase().rpc('list_players')
  if (error) {
    if (/could not find the function|schema cache|PGRST202/i.test(error.message)) {
      throw new Error('Run supabase/migrations/012_players.sql in the Supabase SQL editor, then refresh.')
    }
    throw new Error(error.message)
  }
  if (!Array.isArray(data)) return []
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return []
    const item = row as Record<string, unknown>
    if (typeof item.id !== 'string' || typeof item.display_name !== 'string' || typeof item.stardust !== 'number') {
      return []
    }
    return [
      {
        id: item.id,
        displayName: item.display_name,
        stardust: item.stardust,
        isAdmin: item.is_admin === true,
      },
    ]
  })
}

export async function reviewAdminRequest(requestId: string, approve: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('review_admin_request', {
    request_id: requestId,
    approve,
  })
  if (error) throw new Error(error.message)
}

function cardId(groupId: string, name: string, rarity: number): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const id = `${slug(groupId)}-${slug(name)}-${rarity}`
  if (id.length < 3) throw new Error('Use a group name and a card name')
  return id
}

async function uploadCardImage(cardIdValue: string, file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file')
  if (file.size > 5 * 1024 * 1024) throw new Error('Use an image under 5 MB')
  const extension = file.name.split('.').pop()?.toLowerCase() || 'jpg'
  const path = `${cardIdValue}.${extension}`
  const supabase = getSupabase()
  const uploaded = await supabase.storage.from('card-images').upload(path, file, {
    upsert: true,
    contentType: file.type,
  })
  if (uploaded.error) throw new Error(uploaded.error.message)
  const { data } = supabase.storage.from('card-images').getPublicUrl(path)
  return `${data.publicUrl}?v=${Date.now()}`
}

export async function createCard(input: {
  groupId: string
  groupName: string
  name: string
  rarity: number
  accent: string
  file: File | null
}): Promise<void> {
  const id = cardId(input.groupId, input.name, input.rarity)
  const imageUrl = input.file ? await uploadCardImage(id, input.file) : null
  const { error } = await getSupabase().from('cards').insert({
    id,
    group_id: input.groupId.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    group_name: input.groupName.trim(),
    name: input.name.trim(),
    rarity: input.rarity,
    accent: input.accent,
    image_url: imageUrl,
  })
  if (error) {
    if (error.code === '23505') throw new Error(duplicateCardMessage(error))
    throw new Error(error.message)
  }
}

export async function updateCard(input: {
  id: string
  groupId: string
  groupName: string
  name: string
  rarity: number
  accent: string
  file: File | null
}): Promise<void> {
  const name = input.name.trim()
  const groupName = input.groupName.trim()
  if (name.length < 1) throw new Error('Enter a card name')
  if (groupName.length < 1) throw new Error('Enter a group name')
  if (input.rarity < 1 || input.rarity > 5) throw new Error('Stars must be between 1 and 5')

  const imageUrl = input.file ? await uploadCardImage(input.id, input.file) : null
  const { error } = await getSupabase()
    .from('cards')
    .update({
      group_id: input.groupId.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      group_name: groupName,
      name,
      rarity: input.rarity,
      accent: input.accent,
      ...(imageUrl ? { image_url: imageUrl } : {}),
    })
    .eq('id', input.id)

  if (error) {
    if (error.code === '23505') throw new Error(duplicateCardMessage(error))
    throw new Error(error.message)
  }
}

export async function deleteCard(cardIdValue: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_card', { card_id: cardIdValue })
  if (error) {
    if (/could not find the function|schema cache|PGRST202/i.test(error.message)) {
      throw new Error('Run supabase/migrations/004_card_edit_delete.sql in the Supabase SQL editor, then try again.')
    }
    throw new Error(error.message)
  }
}

export async function fetchAlbum(): Promise<{ player: Player; cards: Card[]; owned: OwnedCard[]; admin: AdminStatus }> {
  const player = await findPlayer()
  if (!player) throw new Error('Sign in to open your album')

  const supabase = getSupabase()
  const [cardsResult, ownedResult, admin] = await Promise.all([
    supabase.from('cards').select(CARD_COLUMNS).order('rarity').order('name'),
    supabase.from('owned_cards').select('card_id, count'),
    fetchAdminStatus(),
  ])

  let cards: Card[]
  if (cardsResult.error && /image_url/i.test(cardsResult.error.message)) {
    const fallback = await supabase.from('cards').select('id, group_id, group_name, name, rarity, accent').order('rarity').order('name')
    if (fallback.error) throw new Error(withCatalogHint(fallback.error.message))
    cards = ((fallback.data ?? []) as Card[]).map((row) => asCard(row))
  } else {
    if (cardsResult.error) throw new Error(withCatalogHint(cardsResult.error.message))
    cards = ((cardsResult.data ?? []) as Card[]).map((row) => asCard(row))
  }

  if (ownedResult.error) throw new Error(withCatalogHint(ownedResult.error.message))

  return {
    player,
    cards,
    owned: (ownedResult.data ?? []) as OwnedCard[],
    admin,
  }
}

function parsePull(value: unknown): Pull {
  if (!value || typeof value !== 'object') throw new Error('The pack came back in an unexpected shape')
  const row = value as Record<string, unknown>
  if (typeof row.card_id !== 'string' || typeof row.name !== 'string' || typeof row.rarity !== 'number') {
    throw new Error('The pack came back in an unexpected shape')
  }
  return {
    card_id: row.card_id,
    name: row.name,
    rarity: row.rarity,
    group_id: typeof row.group_id === 'string' ? row.group_id : '',
    group_name: typeof row.group_name === 'string' ? row.group_name : '',
    accent: typeof row.accent === 'string' ? row.accent : '#e6cb8a',
    duplicate: row.duplicate === true,
    stardust_gained: typeof row.stardust_gained === 'number' ? row.stardust_gained : 0,
  }
}

export async function openPack(): Promise<PackResult> {
  const { data, error } = await getSupabase().rpc('open_pack')
  if (error) throw new Error(error.message)
  if (!data || typeof data !== 'object') throw new Error('The pack came back empty')
  const record = data as Record<string, unknown>
  if (!Array.isArray(record.pulls) || typeof record.stardust !== 'number' || typeof record.packs_left !== 'number') {
    throw new Error('The pack came back in an unexpected shape')
  }
  return {
    stardust: record.stardust,
    packs_left: record.packs_left,
    pulls: record.pulls.map(parsePull),
  }
}

export async function craftCard(cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('craft_card', { card_id: cardId })
  if (error) throw new Error(error.message)
}

function duplicateCardMessage(error: { message?: string; details?: string }): string {
  const detail = `${error.message ?? ''} ${error.details ?? ''}`
  if (/cards_one_legendary_per_group/i.test(detail)) {
    return 'Run supabase/migrations/005_multiple_legendaries.sql in the Supabase SQL editor, then add the legendary again.'
  }
  return 'That card already exists.'
}

export async function claimLegendary(cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('claim_legendary', { card_id: cardId })
  if (error) {
    if (/could not find the function|schema cache|PGRST202/i.test(error.message)) {
      throw new Error('Run supabase/migrations/005_multiple_legendaries.sql in the Supabase SQL editor, then try again.')
    }
    throw new Error(error.message)
  }
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabase().auth.signOut()
  if (error) throw new Error(error.message)
}

const PACK_TIERS: PackTier[] = ['common', 'uncommon', 'rare', 'legendary']

function withShopHint(message: string): string {
  if (/could not find the function|schema cache|PGRST202|pack_stock|market_listings/i.test(message)) {
    return 'Run supabase/migrations/004_shop.sql in the Supabase SQL editor, then refresh.'
  }
  return message
}

function asPackTier(value: unknown): PackTier | null {
  return PACK_TIERS.find((tier) => tier === value) ?? null
}

function parseOdds(value: unknown): { rarity: number; percent: number }[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const row = entry as Record<string, unknown>
    if (typeof row.rarity !== 'number' || typeof row.percent !== 'number') return []
    return [{ rarity: row.rarity, percent: row.percent }]
  })
}

function parseShopPack(value: unknown): ShopPack | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const tier = asPackTier(row.tier)
  if (!tier || typeof row.price !== 'number' || typeof row.stock_left !== 'number') return null
  return {
    tier,
    price: row.price,
    stockLeft: row.stock_left,
    odds: parseOdds(row.odds),
  }
}

function parseListing(value: unknown): MarketListing | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'string' || typeof row.card_id !== 'string' || typeof row.name !== 'string') return null
  if (typeof row.rarity !== 'number' || typeof row.price !== 'number') return null
  return {
    id: row.id,
    cardId: row.card_id,
    name: row.name,
    rarity: row.rarity,
    groupName: typeof row.group_name === 'string' ? row.group_name : '',
    accent: typeof row.accent === 'string' ? row.accent : '#e6cb8a',
    imageUrl: typeof row.image_url === 'string' ? row.image_url : null,
    price: row.price,
    sold: row.sold === true,
    buyerName: typeof row.buyer_name === 'string' ? row.buyer_name : null,
  }
}

export async function fetchShop(): Promise<ShopState> {
  const { data, error } = await getSupabase().rpc('shop_board')
  if (error) throw new Error(withShopHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The shop came back empty')
  const record = data as Record<string, unknown>
  if (!Array.isArray(record.packs) || !Array.isArray(record.listings)) {
    throw new Error('The shop came back in an unexpected shape')
  }
  return {
    packs: record.packs.flatMap((pack) => {
      const parsed = parseShopPack(pack)
      return parsed ? [parsed] : []
    }),
    listings: record.listings.flatMap((listing) => {
      const parsed = parseListing(listing)
      return parsed ? [parsed] : []
    }),
  }
}

export async function buyShopPack(tier: PackTier): Promise<ShopPackResult> {
  const { data, error } = await getSupabase().rpc('buy_shop_pack', { p_tier: tier })
  if (error) throw new Error(withShopHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The pack came back empty')
  const record = data as Record<string, unknown>
  const boughtTier = asPackTier(record.tier)
  if (!boughtTier || !Array.isArray(record.pulls) || typeof record.stardust !== 'number' || typeof record.stock_left !== 'number') {
    throw new Error('The pack came back in an unexpected shape')
  }
  return {
    stardust: record.stardust,
    tier: boughtTier,
    stockLeft: record.stock_left,
    pulls: record.pulls.map(parsePull),
  }
}

function withTriviaHint(message: string): string {
  if (/could not find the function|schema cache|PGRST202|trivia_questions|trivia_ready_at/i.test(message)) {
    return 'Run supabase/migrations/005_trivia.sql in the Supabase SQL editor, then refresh.'
  }
  return message
}

function asChoices(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((choice): choice is string => typeof choice === 'string')
}

function parseTriviaQuestion(value: unknown): TriviaQuestion | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const choices = asChoices(row.choices)
  if (typeof row.id !== 'string' || typeof row.prompt !== 'string' || choices.length < 2) return null
  return { id: row.id, prompt: row.prompt, choices }
}

export async function fetchTrivia(): Promise<TriviaState> {
  const { data, error } = await getSupabase().rpc('trivia_state')
  if (error) throw new Error(withTriviaHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('Trivia came back empty')
  const record = data as Record<string, unknown>
  if (typeof record.ready_at !== 'string' || typeof record.seconds_left !== 'number') {
    throw new Error('Trivia came back in an unexpected shape')
  }
  const question = record.question == null ? null : parseTriviaQuestion(record.question)
  if (record.question != null && !question) throw new Error('Trivia came back in an unexpected shape')
  return {
    readyAt: record.ready_at,
    secondsLeft: record.seconds_left,
    question,
  }
}

export async function answerTrivia(questionId: string, choiceIndex: number): Promise<TriviaResult> {
  const { data, error } = await getSupabase().rpc('answer_trivia', {
    p_question_id: questionId,
    p_choice: choiceIndex,
  })
  if (error) throw new Error(withTriviaHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The answer came back empty')
  const record = data as Record<string, unknown>
  if (
    typeof record.correct !== 'boolean' ||
    typeof record.dust_gained !== 'number' ||
    typeof record.stardust !== 'number' ||
    typeof record.ready_at !== 'string' ||
    typeof record.seconds_left !== 'number' ||
    typeof record.answer !== 'string'
  ) {
    throw new Error('The answer came back in an unexpected shape')
  }
  return {
    correct: record.correct,
    dustGained: record.dust_gained,
    stardust: record.stardust,
    readyAt: record.ready_at,
    secondsLeft: record.seconds_left,
    answer: record.answer,
  }
}

export async function fetchTriviaQuestions(): Promise<TriviaAdminQuestion[]> {
  const { data, error } = await getSupabase().rpc('list_trivia')
  if (error) throw new Error(withTriviaHint(error.message))
  if (!Array.isArray(data)) return []
  return data.flatMap((entry) => {
    const question = parseTriviaQuestion(entry)
    if (!question || !entry || typeof entry !== 'object') return []
    const answerIndex = (entry as Record<string, unknown>).answer_index
    if (typeof answerIndex !== 'number') return []
    return [{ ...question, answerIndex }]
  })
}

export async function createTrivia(input: { prompt: string; choices: string[]; answerIndex: number }): Promise<void> {
  const { error } = await getSupabase().rpc('create_trivia', {
    p_prompt: input.prompt,
    p_choices: input.choices,
    p_answer: input.answerIndex,
  })
  if (error) throw new Error(withTriviaHint(error.message))
}

export async function deleteTrivia(questionId: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_trivia', { p_question_id: questionId })
  if (error) throw new Error(withTriviaHint(error.message))
}

export async function updateTrivia(input: {
  id: string
  prompt: string
  choices: string[]
  answerIndex: number
}): Promise<void> {
  const { error } = await getSupabase().rpc('update_trivia', {
    p_question_id: input.id,
    p_prompt: input.prompt,
    p_choices: input.choices,
    p_answer: input.answerIndex,
  })
  if (error) {
    if (/could not find the function|schema cache|PGRST202/i.test(error.message)) {
      throw new Error('Run supabase/migrations/006_trivia_edit.sql in the Supabase SQL editor, then try again.')
    }
    throw new Error(error.message)
  }
}

function withWorkHint(message: string): string {
  if (/could not find the function|schema cache|PGRST202|work_ready_at/i.test(message)) {
    return 'Run supabase/migrations/007_work.sql in the Supabase SQL editor, then refresh.'
  }
  return message
}

export async function fetchWork(): Promise<WorkState> {
  const { data, error } = await getSupabase().rpc('work_state')
  if (error) throw new Error(withWorkHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('Work came back empty')
  const record = data as Record<string, unknown>
  if (typeof record.ready_at !== 'string' || typeof record.seconds_left !== 'number') {
    throw new Error('Work came back in an unexpected shape')
  }
  return {
    readyAt: record.ready_at,
    secondsLeft: record.seconds_left,
  }
}

export async function doWork(): Promise<WorkResult> {
  const { data, error } = await getSupabase().rpc('do_work')
  if (error) throw new Error(withWorkHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The shift came back empty')
  const record = data as Record<string, unknown>
  if (
    typeof record.dust_gained !== 'number' ||
    typeof record.stardust !== 'number' ||
    typeof record.ready_at !== 'string' ||
    typeof record.seconds_left !== 'number'
  ) {
    throw new Error('The shift came back in an unexpected shape')
  }
  return {
    dustGained: record.dust_gained,
    stardust: record.stardust,
    readyAt: record.ready_at,
    secondsLeft: record.seconds_left,
    pull: parsePull(record.pull),
  }
}

function withPlayerAlbumHint(message: string): string {
  if (/could not find the function|schema cache|PGRST202/i.test(message)) {
    return 'Run supabase/migrations/013_player_cards.sql in the Supabase SQL editor, then refresh.'
  }
  return message
}

function parsePlayerAlbum(data: unknown): PlayerAlbumCard[] {
  if (!Array.isArray(data)) return []
  return data.flatMap((row) => {
    if (!row || typeof row !== 'object') return []
    const item = row as Record<string, unknown>
    if (
      typeof item.card_id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.group_name !== 'string' ||
      typeof item.rarity !== 'number' ||
      typeof item.count !== 'number'
    ) {
      return []
    }
    return [
      {
        cardId: item.card_id,
        name: item.name,
        groupName: item.group_name,
        rarity: item.rarity,
        count: item.count,
      },
    ]
  })
}

export async function fetchPlayerAlbum(playerId: string): Promise<PlayerAlbumCard[]> {
  const { data, error } = await getSupabase().rpc('player_album', { p_player: playerId })
  if (error) throw new Error(withPlayerAlbumHint(error.message))
  return parsePlayerAlbum(data)
}

export async function grantPlayerDust(playerId: string, amount: number): Promise<number> {
  const { data, error } = await getSupabase().rpc('grant_player_dust', { p_player: playerId, p_amount: amount })
  if (error) {
    if (/could not find the function|schema cache|PGRST202/i.test(error.message)) {
      throw new Error('Run supabase/migrations/014_player_dust.sql in the Supabase SQL editor, then refresh.')
    }
    throw new Error(error.message)
  }
  const stardust = typeof data === 'number' ? data : Number(data)
  if (!Number.isFinite(stardust)) throw new Error('The dust update came back empty')
  return stardust
}

export async function grantPlayerCard(playerId: string, cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('grant_player_card', { p_player: playerId, p_card_id: cardId })
  if (error) throw new Error(withPlayerAlbumHint(error.message))
}

export async function revokePlayerCard(playerId: string, cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('revoke_player_card', { p_player: playerId, p_card_id: cardId })
  if (error) throw new Error(withPlayerAlbumHint(error.message))
}

function withQuestHint(message: string): string {
  if (/claim_daily|daily_claimed/i.test(message)) {
    return 'Run supabase/migrations/011_daily.sql in the Supabase SQL editor, then refresh.'
  }
  if (/could not find the function|schema cache|PGRST202|player_quests/i.test(message)) {
    return 'Run supabase/migrations/010_quests.sql in the Supabase SQL editor, then refresh.'
  }
  return message
}

function parseQuest(value: unknown): Quest {
  if (!value || typeof value !== 'object') throw new Error('A quest came back in an unexpected shape')
  const row = value as Record<string, unknown>
  const kind = row.kind
  const reward = row.reward
  if (
    typeof row.id !== 'string' ||
    (kind !== 'work' && kind !== 'trivia' && kind !== 'buy_card' && kind !== 'buy_pack') ||
    (reward !== 'dust' && reward !== 'card' && reward !== 'both') ||
    typeof row.goal !== 'number' ||
    typeof row.progress !== 'number' ||
    typeof row.claimed !== 'boolean'
  ) {
    throw new Error('A quest came back in an unexpected shape')
  }
  return {
    id: row.id,
    kind: kind as QuestKind,
    goal: row.goal,
    progress: row.progress,
    reward: reward as QuestReward,
    claimed: row.claimed,
  }
}

export async function fetchQuests(): Promise<QuestBoard> {
  const { data, error } = await getSupabase().rpc('quest_board')
  if (error) throw new Error(withQuestHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('Quests came back empty')
  const record = data as Record<string, unknown>
  if (!Array.isArray(record.quests) || typeof record.daily_claimed !== 'boolean') {
    throw new Error('Run supabase/migrations/011_daily.sql in the Supabase SQL editor, then refresh.')
  }
  return {
    quests: record.quests.map(parseQuest),
    dailyClaimed: record.daily_claimed,
  }
}

export async function claimDaily(): Promise<QuestClaim> {
  const { data, error } = await getSupabase().rpc('claim_daily')
  if (error) throw new Error(withQuestHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The daily came back empty')
  const record = data as Record<string, unknown>
  if (typeof record.dust_gained !== 'number' || typeof record.stardust !== 'number' || !record.pull) {
    throw new Error('The daily came back in an unexpected shape')
  }
  return {
    dustGained: record.dust_gained,
    stardust: record.stardust,
    pull: parsePull(record.pull),
  }
}

export async function claimQuest(questId: string): Promise<QuestClaim> {
  const { data, error } = await getSupabase().rpc('claim_quest', { p_quest_id: questId })
  if (error) throw new Error(withQuestHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The reward came back empty')
  const record = data as Record<string, unknown>
  if (typeof record.dust_gained !== 'number' || typeof record.stardust !== 'number') {
    throw new Error('The reward came back in an unexpected shape')
  }
  return {
    dustGained: record.dust_gained,
    stardust: record.stardust,
    pull: record.pull ? parsePull(record.pull) : null,
  }
}

export async function buyMarketCard(listingId: string): Promise<{ name: string; duplicate: boolean }> {
  const { data, error } = await getSupabase().rpc('buy_market_card', { p_listing_id: listingId })
  if (error) throw new Error(withShopHint(error.message))
  if (!data || typeof data !== 'object') throw new Error('The purchase came back empty')
  const record = data as Record<string, unknown>
  if (typeof record.name !== 'string') throw new Error('The purchase came back in an unexpected shape')
  return {
    name: record.name,
    duplicate: record.duplicate === true,
  }
}
