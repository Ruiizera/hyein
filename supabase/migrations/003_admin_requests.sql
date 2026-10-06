-- Run this once in the Supabase SQL editor, after 002_admin_images.sql.
-- The first player can still claim admin. After that, other players send a
-- request, and a current admin has to approve it.

create table if not exists public.admin_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'denied')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null
);

create unique index if not exists admin_requests_one_pending
  on public.admin_requests (user_id)
  where status = 'pending';

create index if not exists admin_requests_pending_created_idx
  on public.admin_requests (created_at)
  where status = 'pending';

alter table public.admin_requests enable row level security;
revoke all on table public.admin_requests from anon, authenticated;

create or replace function public.admin_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'is_admin', exists (select 1 from public.admins where user_id = auth.uid()),
    'has_admin', exists (select 1 from public.admins),
    'request_status', (
      select r.status
      from public.admin_requests r
      where r.user_id = auth.uid()
      order by r.created_at desc
      limit 1
    ),
    'pending_count', case
      when exists (select 1 from public.admins where user_id = auth.uid())
      then (select count(*)::int from public.admin_requests where status = 'pending')
      else 0
    end
  );
$$;

create or replace function public.request_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in first';
  end if;

  if not exists (select 1 from public.players where id = v_uid) then
    raise exception 'Create your album before asking to be admin';
  end if;

  if exists (select 1 from public.admins where user_id = v_uid) then
    raise exception 'You are already an admin';
  end if;

  if not exists (select 1 from public.admins) then
    raise exception 'Nobody is admin yet. Claim that role first.';
  end if;

  if exists (
    select 1
    from public.admin_requests
    where user_id = v_uid
      and status = 'pending'
  ) then
    raise exception 'Your request is already waiting';
  end if;

  insert into public.admin_requests (user_id) values (v_uid);
end;
$$;

create or replace function public.list_admin_requests()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an admin can see requests';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'display_name', coalesce(p.display_name, 'Unknown'),
        'created_at', r.created_at
      )
      order by r.created_at
    )
    from public.admin_requests r
    left join public.players p on p.id = r.user_id
    where r.status = 'pending'
  ), '[]'::jsonb);
end;
$$;

create or replace function public.review_admin_request(request_id uuid, approve boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Only an admin can review requests';
  end if;

  select user_id
  into v_target
  from public.admin_requests
  where id = request_id
    and status = 'pending'
  for update;

  if v_target is null then
    raise exception 'That request is no longer waiting';
  end if;

  if v_target = v_uid then
    raise exception 'You cannot review your own request';
  end if;

  if approve then
    insert into public.admins (user_id)
    values (v_target)
    on conflict (user_id) do nothing;

    update public.admin_requests
    set status = 'approved',
        reviewed_at = now(),
        reviewed_by = v_uid
    where id = request_id;
  else
    update public.admin_requests
    set status = 'denied',
        reviewed_at = now(),
        reviewed_by = v_uid
    where id = request_id;
  end if;
end;
$$;

revoke all on function public.request_admin() from public, anon;
revoke all on function public.list_admin_requests() from public, anon;
revoke all on function public.review_admin_request(uuid, boolean) from public, anon;
grant execute on function public.request_admin() to authenticated;
grant execute on function public.list_admin_requests() to authenticated;
grant execute on function public.review_admin_request(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
