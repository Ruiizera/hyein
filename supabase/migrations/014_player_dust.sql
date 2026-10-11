-- Admin can add dust to a player.
-- Run this once in the Supabase SQL editor, after 013_player_cards.sql.
-- Amount is 1–100000 dust. Only an admin can call this.

create or replace function public.grant_player_dust(p_player uuid, p_amount int)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stardust int;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can add dust';
  end if;

  if p_amount is null or p_amount < 1 or p_amount > 100000 then
    raise exception 'Add between 1 and 100000 dust';
  end if;

  update public.players
  set stardust = stardust + p_amount
  where id = p_player
  returning stardust into v_stardust;

  if not found then
    raise exception 'That player does not have an album';
  end if;

  return v_stardust;
end;
$$;

revoke all on function public.grant_player_dust(uuid, int) from public, anon;
grant execute on function public.grant_player_dust(uuid, int) to authenticated;

comment on function public.grant_player_dust(uuid, int) is
  'Adds 1-100000 dust to one player. Admins only.';

notify pgrst, 'reload schema';
