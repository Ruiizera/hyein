-- Run this in the Supabase SQL editor, after 006_grant_card.sql.
-- Safe to run again. Lets the catalog admin remove one copy of a card from a player's collection.
-- The last copy leaves the album.

drop function if exists public.revoke_card(uuid, text);

create function public.revoke_card(target_player uuid, target_card text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the album admin can remove cards from a collection';
  end if;

  select oc.count
  into v_count
  from public.owned_cards oc
  where oc.player_id = target_player
    and oc.card_id = target_card;

  if not found then
    raise exception 'That player does not have this card';
  end if;

  perform set_config('app.allow_legendary', 'on', true);

  if v_count <= 1 then
    delete from public.owned_cards oc
    where oc.player_id = target_player
      and oc.card_id = target_card;
  else
    update public.owned_cards oc
    set count = oc.count - 1
    where oc.player_id = target_player
      and oc.card_id = target_card;
  end if;
end;
$$;

revoke all on function public.revoke_card(uuid, text) from public, anon;
grant execute on function public.revoke_card(uuid, text) to authenticated;

notify pgrst, 'reload schema';
