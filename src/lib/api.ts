import type { Card, ListedCard, ListedPlayer, OwnedCard, PackResult, Player, Pull } from '../types.ts'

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

function asListedCard(value: unknown): ListedCard | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (typeof row.card_id !== 'string' || typeof row.name !== 'string') return null
  return {
    id: row.card_id,
    name: row.name,
    groupName: typeof row.group_name === 'string' ? row.group_name : '',
    rarity: typeof row.rarity === 'number' ? row.rarity : 1,
    accent: typeof row.accent === 'string' ? row.accent : '#e6cb8a',
    imageUrl: typeof row.image_url === 'string' ? row.image_url : null,
    count: typeof row.count === 'number' ? row.count : 1,
  }
}

function asListedPlayer(row: Record<string, unknown>): ListedPlayer {
  if (
    typeof row.id !== 'string' ||
    typeof row.display_name !== 'string' ||
    typeof row.stardust !== 'number' ||
    typeof row.packs_opened_today !== 'number' ||
    typeof row.packs_reset_on !== 'string'
  ) {
    throw new Error('The player list came back in an unexpected shape')
  }
  const cards = (Array.isArray(row.cards) ? row.cards : [])
    .flatMap((card) => {
      const listed = asListedCard(card)
      return listed ? [listed] : []
    })
    .sort((a, b) => a.groupName.localeCompare(b.groupName) || a.rarity - b.rarity || a.name.localeCompare(b.name))
  return {
    id: row.id,
    display_name: row.display_name,
    stardust: row.stardust,
    packs_opened_today: row.packs_opened_today,
    packs_reset_on: row.packs_reset_on.slice(0, 10),
    cardsOwned: typeof row.cards_owned === 'number' ? row.cards_owned : cards.length,
    isAdmin: row.is_admin === true,
    cards,
  }
}

export async function grantCard(playerId: string, cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('grant_card', { target_player: playerId, target_card: cardId })
  if (error) {
    if (/grant_card|schema cache|could not find the function/i.test(error.message)) {
      throw new Error('Run supabase/migrations/006_grant_card.sql in the Supabase SQL editor, then refresh.')
    }
    throw new Error(error.message)
  }
}

export async function revokeCard(playerId: string, cardId: string): Promise<void> {
  const { error } = await getSupabase().rpc('revoke_card', { target_player: playerId, target_card: cardId })
  if (error) {
    if (/revoke_card|schema cache|could not find the function/i.test(error.message)) {
      throw new Error('Run supabase/migrations/008_revoke_card.sql in the Supabase SQL editor, then refresh.')
    }
    throw new Error(error.message)
  }
}

export async function fetchPlayers(): Promise<ListedPlayer[]> {
  const { data, error } = await getSupabase().rpc('list_players')
  if (error) {
    if (/list_players|schema cache|could not find the function/i.test(error.message)) {
      throw new Error('Run supabase/migrations/003_list_players.sql in the Supabase SQL editor, then refresh.')
    }
    throw new Error(error.message)
  }
  if (!Array.isArray(data)) return []
  if (data.length > 0 && (data[0] === null || typeof data[0] !== 'object' || !('cards' in data[0]))) {
    throw new Error('Run supabase/migrations/003_list_players.sql again in the Supabase SQL editor, then refresh.')
  }
  return data.map((row) => asListedPlayer(row as Record<string, unknown>))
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
