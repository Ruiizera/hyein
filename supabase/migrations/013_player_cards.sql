-- Admin edits to a player's album.
-- Run this once in the Supabase SQL editor, after 012_players.sql.
-- An admin can see a player's cards and add or remove one copy.
-- Adding a 5★ card is allowed here. Packs and claims keep their own rules.

create or replace function public.player_album(p_player uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can see a player album';
  end if;

  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'That player does not have an album';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'card_id', c.id,
        'name', c.name,
        'group_name', c.group_name,
        'rarity', c.rarity,
        'count', oc.count
      )
      order by c.group_name, c.rarity, c.name
    )
    from public.owned_cards oc
    join public.cards c on c.id = oc.card_id
    where oc.player_id = p_player
  ), '[]'::jsonb);
end;
$$;

create or replace function public.grant_player_card(p_player uuid, p_card_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can add a card';
  end if;

  if not exists (select 1 from public.players where id = p_player) then
    raise exception 'That player does not have an album';
  end if;

  if not exists (select 1 from public.cards where id = p_card_id) then
    raise exception 'That card is not in the catalog';
  end if;

  perform set_config('app.allow_legendary', 'on', true);

  insert into public.owned_cards (player_id, card_id, count)
  values (p_player, p_card_id, 1)
  on conflict (player_id, card_id) do update
  set count = public.owned_cards.count + 1;
end;
$$;

create or replace function public.revoke_player_card(p_player uuid, p_card_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can remove a card';
  end if;

  select oc.count
  into v_count
  from public.owned_cards oc
  where oc.player_id = p_player
    and oc.card_id = p_card_id
  for update;

  if not found then
    raise exception 'That player does not own this card';
  end if;

  if v_count <= 1 then
    delete from public.owned_cards
    where player_id = p_player
      and card_id = p_card_id;
  else
    perform set_config('app.allow_legendary', 'on', true);

    update public.owned_cards
    set count = count - 1
    where player_id = p_player
      and card_id = p_card_id;
  end if;
end;
$$;

revoke all on function public.player_album(uuid) from public, anon;
revoke all on function public.grant_player_card(uuid, text) from public, anon;
revoke all on function public.revoke_player_card(uuid, text) from public, anon;

grant execute on function public.player_album(uuid) to authenticated;
grant execute on function public.grant_player_card(uuid, text) to authenticated;
grant execute on function public.revoke_player_card(uuid, text) to authenticated;

comment on function public.player_album(uuid) is
  'Cards owned by one player. Admins only.';
comment on function public.grant_player_card(uuid, text) is
  'Adds one copy of a catalog card to a player. Admins only.';
comment on function public.revoke_player_card(uuid, text) is
  'Removes one copy of a card from a player. Admins only.';

notify pgrst, 'reload schema';
