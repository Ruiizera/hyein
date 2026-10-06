-- Run this once in the Supabase SQL editor, after 001_init.sql.
-- It lets an admin add cards and upload images. The first signed-in player
-- can claim admin from the Catalog page. Later players cannot.

alter table public.cards add column if not exists image_url text;

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins
    where user_id = auth.uid()
  );
$$;

create or replace function public.admin_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'is_admin', exists (select 1 from public.admins where user_id = auth.uid()),
    'has_admin', exists (select 1 from public.admins)
  );
$$;

create or replace function public.become_admin()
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
    raise exception 'Create your album before becoming admin';
  end if;

  if exists (select 1 from public.admins) then
    raise exception 'An admin already exists';
  end if;

  insert into public.admins (user_id) values (v_uid);
end;
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.admin_status() from public, anon;
revoke all on function public.become_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.admin_status() to authenticated;
grant execute on function public.become_admin() to authenticated;

grant insert, update, delete on table public.cards to authenticated;

drop policy if exists "admins insert cards" on public.cards;
drop policy if exists "admins update cards" on public.cards;
drop policy if exists "admins delete cards" on public.cards;

create policy "admins insert cards"
  on public.cards
  for insert
  to authenticated
  with check (public.is_admin());

create policy "admins update cards"
  on public.cards
  for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "admins delete cards"
  on public.cards
  for delete
  to authenticated
  using (public.is_admin());

insert into storage.buckets (id, name, public)
values ('card-images', 'card-images', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "card images are public" on storage.objects;
drop policy if exists "admins insert card images" on storage.objects;
drop policy if exists "admins update card images" on storage.objects;
drop policy if exists "admins delete card images" on storage.objects;

create policy "card images are public"
  on storage.objects
  for select
  to public
  using (bucket_id = 'card-images');

create policy "admins insert card images"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'card-images' and public.is_admin());

create policy "admins update card images"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'card-images' and public.is_admin())
  with check (bucket_id = 'card-images' and public.is_admin());

create policy "admins delete card images"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'card-images' and public.is_admin());

notify pgrst, 'reload schema';
