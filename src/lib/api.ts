import type { Card, OwnedCard, PackResult, Player, Pull } from '../types.ts'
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

export async function startAlbum(displayName: string): Promise<void> {
  const supabase = getSupabase()
  const name = displayName.trim()
  if (name.length < 1 || name.length > 24) {
    throw new Error('Use a name between 1 and 24 characters')
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new Error(sessionError.message)

  let userId = sessionData.session?.user.id
  if (!userId) {
    const signedIn = await supabase.auth.signInAnonymously()
    if (signedIn.error) throw new Error(signedIn.error.message)
    userId = signedIn.data.user?.id
  }
  if (!userId) throw new Error('Sign-in did not return a player')

  const { error } = await supabase.from('players').insert({
    id: userId,
    display_name: name,
  })
  if (!error) return
  if (error.code === '23505') {
    throw new Error('That name is already used. Pick another.')
  }
  throw new Error(withCatalogHint(error.message))
}

export async function fetchAlbum(): Promise<{ player: Player; cards: Card[]; owned: OwnedCard[] }> {
  const player = await findPlayer()
  if (!player) throw new Error('Sign in to open your album')

  const supabase = getSupabase()
  const [cardsResult, ownedResult] = await Promise.all([
    supabase.from('cards').select('id, group_id, group_name, name, rarity, accent').order('rarity').order('name'),
    supabase.from('owned_cards').select('card_id, count'),
  ])

  if (cardsResult.error) throw new Error(withCatalogHint(cardsResult.error.message))
  if (ownedResult.error) throw new Error(withCatalogHint(ownedResult.error.message))

  return {
    player,
    cards: (cardsResult.data ?? []) as Card[],
    owned: (ownedResult.data ?? []) as OwnedCard[],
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

export async function claimLegendary(groupId: string): Promise<void> {
  const { error } = await getSupabase().rpc('claim_legendary', { group_id: groupId })
  if (error) throw new Error(error.message)
}

export async function signOut(): Promise<void> {
  const { error } = await getSupabase().auth.signOut()
  if (error) throw new Error(error.message)
}
