-- Run this in the Supabase SQL editor, after 002_admin_images.sql.
-- Safe to run again. Lets the catalog admin see every album player and the cards they own.
-- Other players still only see themselves.

drop function if exists public.list_players();

create function public.list_players()
returns table (
  id uuid,
  display_name text,
  stardust int,
  packs_opened_today int,
  packs_reset_on date,
  cards_owned int,
  is_admin boolean,
  cards jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the album admin can view players';
  end if;

  return query
  select
    p.id,
    p.display_name,
    p.stardust,
    p.packs_opened_today,
    p.packs_reset_on,
    (
      select count(*)::int
      from public.owned_cards oc
      where oc.player_id = p.id
    ),
    exists (
      select 1
      from public.admins a
      where a.user_id = p.id
    ),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'card_id', c.id,
            'name', c.name,
            'group_name', c.group_name,
            'rarity', c.rarity,
            'accent', c.accent,
            'image_url', c.image_url,
            'count', oc.count
          )
          order by c.group_name, c.rarity, c.name
        )
        from public.owned_cards oc
        join public.cards c on c.id = oc.card_id
        where oc.player_id = p.id
      ),
      '[]'::jsonb
    )
  from public.players p
  order by lower(p.display_name);
end;
$$;

revoke all on function public.list_players() from public, anon;
grant execute on function public.list_players() to authenticated;

notify pgrst, 'reload schema';
