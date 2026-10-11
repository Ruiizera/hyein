-- Work.
-- Run this once in the Supabase SQL editor, after 005_trivia.sql.
-- A shift pays one random 1–4★ card and 50–200 dust, then waits 10 minutes.
-- Keep that range and wait in sync with WORK_DUST_MIN, WORK_DUST_MAX,
-- and WORK_COOLDOWN_SECONDS in src/lib/game.ts.
-- Legendaries stay a set reward, same as packs.

alter table public.players
  add column if not exists work_ready_at timestamptz not null default now();

create or replace function public.work_seconds_left(p_ready_at timestamptz)
returns int
language sql
stable
set search_path = public
as $$
  select greatest(0, ceil(extract(epoch from (p_ready_at - now())))::int);
$$;

create or replace function public.work_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to work';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid;

  if not found then
    raise exception 'Create your album before working';
  end if;

  return jsonb_build_object(
    'ready_at', v_player.work_ready_at,
    'seconds_left', public.work_seconds_left(v_player.work_ready_at)
  );
end;
$$;

create or replace function public.do_work()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_card public.cards%rowtype;
  v_existing int;
  v_duplicate boolean;
  v_dust int;
  v_stardust int;
  v_ready_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to work';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before working';
  end if;

  if v_player.work_ready_at > now() then
    raise exception 'Work is cooling down';
  end if;

  select *
  into v_card
  from public.cards
  where rarity between 1 and 4
  order by random()
  limit 1;

  if not found then
    raise exception 'The card catalog is empty';
  end if;

  select oc.count
  into v_existing
  from public.owned_cards oc
  where oc.player_id = v_uid
    and oc.card_id = v_card.id;

  if not found then
    insert into public.owned_cards (player_id, card_id, count)
    values (v_uid, v_card.id, 1);
    v_duplicate := false;
  else
    update public.owned_cards
    set count = count + 1
    where player_id = v_uid
      and card_id = v_card.id;
    v_duplicate := true;
  end if;

  v_dust := 50 + floor(random() * 151)::int;

  update public.players
  set
    stardust = stardust + v_dust,
    work_ready_at = now() + interval '10 minutes'
  where id = v_uid
  returning stardust, work_ready_at into v_stardust, v_ready_at;

  return jsonb_build_object(
    'dust_gained', v_dust,
    'stardust', v_stardust,
    'ready_at', v_ready_at,
    'seconds_left', public.work_seconds_left(v_ready_at),
    'pull', jsonb_build_object(
      'card_id', v_card.id,
      'name', v_card.name,
      'rarity', v_card.rarity,
      'group_id', v_card.group_id,
      'group_name', v_card.group_name,
      'accent', v_card.accent,
      'duplicate', v_duplicate,
      'stardust_gained', 0
    )
  );
end;
$$;

revoke all on function public.work_seconds_left(timestamptz) from public, anon, authenticated;
revoke all on function public.work_state() from public, anon;
revoke all on function public.do_work() from public, anon;

grant execute on function public.work_state() to authenticated;
grant execute on function public.do_work() to authenticated;

comment on function public.work_state() is
  'The signed-in player''s work cooldown. A shift is ready when seconds_left is 0.';
comment on function public.do_work() is
  'Pays one random 1-4 star card and 50-200 dust, then waits 10 minutes.';

notify pgrst, 'reload schema';
