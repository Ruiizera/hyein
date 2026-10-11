-- Daily claim.
-- Run this once in the Supabase SQL editor, after 010_quests.sql.
-- Once a day the signed-in player can claim 100–200 dust and a random 1★–4★ card.
-- It resets at midnight UTC.
-- Keep the dust range in sync with DAILY_DUST_MIN and DAILY_DUST_MAX in src/lib/game.ts.

alter table public.players
  add column if not exists daily_claimed_on date;

create or replace function public.quest_board()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_player public.players%rowtype;
  v_quests jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in to see your quests';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before taking quests';
  end if;

  perform public.ensure_quests(v_uid, v_today);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'kind', q.kind,
        'goal', q.goal,
        'progress', q.progress,
        'reward', q.reward,
        'claimed', q.claimed
      )
      order by case q.kind
        when 'work' then 1
        when 'trivia' then 2
        when 'buy_card' then 3
        else 4
      end
    ),
    '[]'::jsonb
  )
  into v_quests
  from public.player_quests q
  where q.player_id = v_uid
    and q.quest_on = v_today;

  return jsonb_build_object(
    'quests', v_quests,
    'daily_claimed', coalesce(v_player.daily_claimed_on = v_today, false)
  );
end;
$$;

create or replace function public.claim_daily()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_player public.players%rowtype;
  v_card_id text;
  v_pull jsonb;
  v_dust int;
  v_stardust int;
begin
  if v_uid is null then
    raise exception 'Sign in to claim the daily';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before claiming the daily';
  end if;

  if v_player.daily_claimed_on = v_today then
    raise exception 'You already claimed today''s daily';
  end if;

  select c.id
  into v_card_id
  from public.cards c
  where c.rarity between 1 and 4
  order by random()
  limit 1;

  if v_card_id is null then
    raise exception 'The card catalog is empty';
  end if;

  v_pull := public.give_card(v_uid, v_card_id);
  v_dust := 100 + floor(random() * 101)::int;

  update public.players
  set
    stardust = stardust + v_dust,
    daily_claimed_on = v_today
  where id = v_uid
  returning stardust into v_stardust;

  return jsonb_build_object(
    'dust_gained', v_dust,
    'stardust', v_stardust,
    'pull', v_pull
  );
end;
$$;

revoke all on function public.claim_daily() from public, anon;
grant execute on function public.claim_daily() to authenticated;

comment on function public.claim_daily() is
  'Pays 100-200 dust and a random 1-4 star card once per UTC day.';

notify pgrst, 'reload schema';
