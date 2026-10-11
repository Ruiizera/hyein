-- Run this in the Supabase SQL editor, after 003_list_players.sql.
-- Safe to run again. Lets the catalog admin add a catalog card to a player's collection.
-- A card they already own gains another copy. Legendary cards are allowed here.

drop function if exists public.grant_card(uuid, text);

create function public.grant_card(target_player uuid, target_card text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card public.cards%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the album admin can add cards to a collection';
  end if;

  if not exists (select 1 from public.players where id = target_player) then
    raise exception 'That player does not have an album';
  end if;

  select *
  into v_card
  from public.cards
  where id = target_card;

  if not found then
    raise exception 'Unknown card';
  end if;

  perform set_config('app.allow_legendary', 'on', true);

  insert into public.owned_cards as owned (player_id, card_id, count)
  values (target_player, v_card.id, 1)
  on conflict (player_id, card_id)
  do update set count = owned.count + 1;
end;
$$;

revoke all on function public.grant_card(uuid, text) from public, anon;
grant execute on function public.grant_card(uuid, text) to authenticated;

notify pgrst, 'reload schema';
