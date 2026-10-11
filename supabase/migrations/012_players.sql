-- Admin player list.
-- Run this once in the Supabase SQL editor, after 003_admin_requests.sql.
-- Only an admin can read every album. Other players still see only their own row.
-- Drop first so a re-run can change the return type.

drop function if exists public.list_players();

create or replace function public.list_players()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can see players';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'display_name', p.display_name,
        'stardust', p.stardust,
        'is_admin', exists (
          select 1
          from public.admins a
          where a.user_id = p.id
        )
      )
      order by lower(p.display_name)
    )
    from public.players p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_players() from public, anon;
grant execute on function public.list_players() to authenticated;

comment on function public.list_players() is
  'Every album name, dust, and admin flag. Admins only.';

notify pgrst, 'reload schema';
