-- Daily quests.
-- Run this once in the Supabase SQL editor, after 009_claim_consume.sql.
-- Each player gets 3 random quests at midnight UTC: work 3 times, answer trivia
-- a few times, buy a market card, or buy a shop pack.
-- A quest pays dust (60–300), a random 1★–4★ card, or both.
-- Keep the dust range in sync with QUEST_DUST_MIN and QUEST_DUST_MAX in src/lib/game.ts.

create table public.player_quests (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  quest_on date not null,
  kind text not null check (kind in ('work', 'trivia', 'buy_card', 'buy_pack')),
  goal int not null check (goal between 1 and 4),
  progress int not null default 0 check (progress >= 0),
  reward text not null check (reward in ('dust', 'card', 'both')),
  claimed boolean not null default false,
  unique (player_id, quest_on, kind)
);

create index player_quests_day_idx on public.player_quests (player_id, quest_on);

alter table public.player_quests enable row level security;

revoke all on table public.player_quests from anon, authenticated;

create or replace function public.ensure_quests(p_player uuid, p_today date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(4100412, hashtext(p_player::text));

  if exists (
    select 1
    from public.player_quests
    where player_id = p_player
      and quest_on = p_today
  ) then
    return;
  end if;

  insert into public.player_quests (player_id, quest_on, kind, goal, reward)
  select
    p_player,
    p_today,
    picked.kind,
    case picked.kind
      when 'work' then 3
      when 'trivia' then 2 + floor(random() * 3)::int
      else 1
    end,
    case floor(random() * 3)::int
      when 0 then 'dust'
      when 1 then 'card'
      else 'both'
    end
  from (
    select kind
    from (values ('work'), ('trivia'), ('buy_card'), ('buy_pack')) as kinds (kind)
    order by random()
    limit 3
  ) as picked;
end;
$$;

create or replace function public.bump_quest(p_player uuid, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('utc', now()))::date;
begin
  perform public.ensure_quests(p_player, v_today);

  update public.player_quests
  set progress = least(goal, progress + 1)
  where player_id = p_player
    and quest_on = v_today
    and kind = p_kind
    and claimed = false;
end;
$$;

create or replace function public.quest_board()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_quests jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in to see your quests';
  end if;

  perform 1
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

  return jsonb_build_object('quests', v_quests);
end;
$$;

create or replace function public.claim_quest(p_quest_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_quest public.player_quests%rowtype;
  v_card_id text;
  v_pull jsonb;
  v_dust int := 0;
  v_stardust int;
begin
  if v_uid is null then
    raise exception 'Sign in to claim a quest';
  end if;

  perform 1
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before claiming a quest';
  end if;

  select *
  into v_quest
  from public.player_quests
  where id = p_quest_id
    and player_id = v_uid
  for update;

  if not found or v_quest.quest_on <> v_today then
    raise exception 'That quest is not on today''s board';
  end if;

  if v_quest.claimed then
    raise exception 'You already claimed this quest';
  end if;

  if v_quest.progress < v_quest.goal then
    raise exception 'Finish the quest before claiming it';
  end if;

  if v_quest.reward in ('card', 'both') then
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
  end if;

  if v_quest.reward in ('dust', 'both') then
    v_dust := 60 + floor(random() * 241)::int;
  end if;

  update public.player_quests
  set claimed = true
  where id = v_quest.id;

  update public.players
  set stardust = stardust + v_dust
  where id = v_uid
  returning stardust into v_stardust;

  return jsonb_build_object(
    'dust_gained', v_dust,
    'stardust', v_stardust,
    'pull', v_pull
  );
end;
$$;

-- Count a finished shift toward today's work quest.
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

  perform public.bump_quest(v_uid, 'work');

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

-- Each answer, right or wrong, counts toward today's trivia quest.
create or replace function public.answer_trivia(p_question_id uuid, p_choice int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_question public.trivia_questions%rowtype;
  v_correct boolean;
  v_dust int := 0;
  v_stardust int;
  v_ready_at timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in to play trivia';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before playing trivia';
  end if;

  if v_player.trivia_ready_at > now() then
    raise exception 'Trivia is cooling down';
  end if;

  if v_player.trivia_question_id is distinct from p_question_id then
    raise exception 'That question has changed. Refresh and try the new one.';
  end if;

  select *
  into v_question
  from public.trivia_questions
  where id = p_question_id;

  if not found then
    raise exception 'That question was removed';
  end if;

  if p_choice is null or p_choice < 0 or p_choice >= cardinality(v_question.choices) then
    raise exception 'Pick one of the choices';
  end if;

  v_correct := p_choice = v_question.answer_index;
  if v_correct then
    v_dust := 50 + floor(random() * 51)::int;
  end if;

  update public.players
  set
    stardust = stardust + v_dust,
    trivia_ready_at = now() + interval '5 minutes',
    trivia_question_id = null
  where id = v_uid
  returning stardust, trivia_ready_at into v_stardust, v_ready_at;

  perform public.bump_quest(v_uid, 'trivia');

  return jsonb_build_object(
    'correct', v_correct,
    'dust_gained', v_dust,
    'stardust', v_stardust,
    'ready_at', v_ready_at,
    'seconds_left', public.trivia_seconds_left(v_ready_at),
    'answer', v_question.choices[v_question.answer_index + 1]
  );
end;
$$;

create or replace function public.buy_shop_pack(p_tier text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_player public.players%rowtype;
  v_cost int;
  v_remaining int;
  v_group_id text;
  v_rarity int;
  v_card_id text;
  v_pull jsonb;
  v_pulls jsonb := '[]'::jsonb;
  v_dust int := 0;
  v_stardust int;
  v_index int;
begin
  if v_uid is null then
    raise exception 'Sign in to buy a pack';
  end if;

  v_cost := public.shop_pack_price(p_tier);
  if v_cost is null then
    raise exception 'Unknown pack';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before buying a pack';
  end if;

  perform public.ensure_shop(v_uid, v_today);

  select remaining
  into v_remaining
  from public.pack_stock
  where player_id = v_uid
    and tier = p_tier
    and stock_on = v_today
  for update;

  if v_remaining is null or v_remaining <= 0 then
    raise exception 'That pack is sold out today';
  end if;

  if v_player.stardust < v_cost then
    raise exception 'Not enough stardust';
  end if;

  for v_index in 1..5 loop
    select c.group_id
    into v_group_id
    from public.cards c
    where c.rarity between 1 and 4
    group by c.group_id
    order by random()
    limit 1;

    if v_group_id is null then
      raise exception 'The card catalog is empty';
    end if;

    v_rarity := public.shop_pack_rarity(p_tier);

    select c.id
    into v_card_id
    from public.cards c
    where c.group_id = v_group_id
      and c.rarity = v_rarity
    order by random()
    limit 1;

    if v_card_id is null then
      select c.id
      into v_card_id
      from public.cards c
      where c.group_id = v_group_id
        and c.rarity between 1 and 4
      order by random()
      limit 1;
    end if;

    if v_card_id is null then
      raise exception 'This group has no cards to pull';
    end if;

    v_pull := public.give_card(v_uid, v_card_id);
    v_dust := v_dust + coalesce((v_pull ->> 'stardust_gained')::int, 0);
    v_pulls := v_pulls || jsonb_build_array(v_pull);
  end loop;

  update public.pack_stock
  set remaining = remaining - 1
  where player_id = v_uid
    and tier = p_tier
    and stock_on = v_today
  returning remaining into v_remaining;

  update public.players
  set stardust = stardust - v_cost + v_dust
  where id = v_uid
  returning stardust into v_stardust;

  perform public.bump_quest(v_uid, 'buy_pack');

  return jsonb_build_object(
    'stardust', v_stardust,
    'tier', p_tier,
    'stock_left', v_remaining,
    'pulls', v_pulls
  );
end;
$$;

create or replace function public.buy_market_card(p_listing_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_player public.players%rowtype;
  v_listing public.market_listings%rowtype;
  v_pull jsonb;
  v_stardust int;
begin
  if v_uid is null then
    raise exception 'Sign in to buy a card';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before buying a card';
  end if;

  select *
  into v_listing
  from public.market_listings
  where id = p_listing_id
  for update;

  if not found or v_listing.listed_on <> v_today then
    raise exception 'That listing is no longer on the board';
  end if;

  if v_listing.buyer_id is not null then
    raise exception 'Someone already bought that card';
  end if;

  if v_player.stardust < v_listing.price then
    raise exception 'Not enough stardust';
  end if;

  v_pull := public.give_card(v_uid, v_listing.card_id);

  update public.market_listings
  set buyer_id = v_uid
  where id = v_listing.id;

  update public.players
  set stardust = stardust - v_listing.price
  where id = v_uid
  returning stardust into v_stardust;

  perform public.bump_quest(v_uid, 'buy_card');

  return jsonb_build_object(
    'stardust', v_stardust,
    'card_id', v_pull ->> 'card_id',
    'name', v_pull ->> 'name',
    'duplicate', coalesce((v_pull ->> 'duplicate')::boolean, false)
  );
end;
$$;

revoke all on function public.ensure_quests(uuid, date) from public, anon, authenticated;
revoke all on function public.bump_quest(uuid, text) from public, anon, authenticated;
revoke all on function public.quest_board() from public, anon;
revoke all on function public.claim_quest(uuid) from public, anon;

grant execute on function public.quest_board() to authenticated;
grant execute on function public.claim_quest(uuid) to authenticated;

comment on function public.quest_board() is
  'Three random quests for the signed-in player. The board resets at midnight UTC.';
comment on function public.claim_quest(uuid) is
  'Pays a finished quest: 60-300 dust, a random 1-4 star card, or both.';

notify pgrst, 'reload schema';
