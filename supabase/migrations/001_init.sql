-- Star Album
-- Run this once in the Supabase SQL editor.
-- Friends sign in with email and password. In Authentication → Sign In / Providers → Email,
-- turn off Confirm email so a new account can open the album immediately.
--
-- Packs, crafting, and the 5★ claim run as that signed-in user (auth.uid()).
-- The functions are security definer so a browser
-- cannot write around the rules. A trigger blocks any other insert of a 5★ card.

create table public.cards (
  id text primary key,
  group_id text not null,
  group_name text not null,
  name text not null,
  rarity int not null check (rarity between 1 and 5),
  accent text not null
);

create unique index cards_one_legendary_per_group
  on public.cards (group_id)
  where rarity = 5;

create index cards_group_rarity_idx on public.cards (group_id, rarity);

create table public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (
    char_length(display_name) between 1 and 24
    and display_name = btrim(display_name)
  ),
  stardust int not null default 0 check (stardust >= 0),
  packs_opened_today int not null default 0 check (packs_opened_today between 0 and 3),
  packs_reset_on date not null default (timezone('utc', now()))::date
);

create unique index players_display_name_unique on public.players (lower(display_name));

create table public.owned_cards (
  player_id uuid not null references public.players (id) on delete cascade,
  card_id text not null references public.cards (id),
  count int not null default 1 check (count >= 1),
  primary key (player_id, card_id)
);

alter table public.cards enable row level security;
alter table public.players enable row level security;
alter table public.owned_cards enable row level security;

create policy "cards are readable"
  on public.cards
  for select
  to authenticated
  using (true);

create policy "players read own"
  on public.players
  for select
  to authenticated
  using (id = auth.uid());

create policy "players insert own"
  on public.players
  for insert
  to authenticated
  with check (
    id = auth.uid()
    and stardust = 0
    and packs_opened_today = 0
  );

create policy "owned cards read own"
  on public.owned_cards
  for select
  to authenticated
  using (player_id = auth.uid());

revoke all on table public.cards from anon, authenticated;
grant select on table public.cards to authenticated;

revoke all on table public.players from anon, authenticated;
grant select, insert on table public.players to authenticated;

revoke all on table public.owned_cards from anon, authenticated;
grant select on table public.owned_cards to authenticated;

create or replace function public.reject_direct_legendary()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_rarity int;
begin
  select rarity
  into v_rarity
  from public.cards
  where id = new.card_id;

  if v_rarity = 5
    and coalesce(current_setting('app.allow_legendary', true), '') is distinct from 'on' then
    raise exception 'Legendary cards can only be claimed by completing the 1-4 star set';
  end if;

  return new;
end;
$$;

create trigger owned_cards_legendary
  before insert or update on public.owned_cards
  for each row
  execute function public.reject_direct_legendary();

create or replace function public.open_pack()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_card public.cards%rowtype;
  v_today date := (timezone('utc', now()))::date;
  v_opened int;
  v_group_id text;
  v_roll int;
  v_rarity int;
  v_existing int;
  v_gained int;
  v_dust int := 0;
  v_duplicate boolean;
  v_pulls jsonb := '[]'::jsonb;
  v_stardust int;
  v_index int;
begin
  if v_uid is null then
    raise exception 'Sign in to open a pack';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before opening a pack';
  end if;

  if v_player.packs_reset_on < v_today then
    v_opened := 0;
  else
    v_opened := v_player.packs_opened_today;
  end if;

  if v_opened >= 3 then
    raise exception 'No packs left today';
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

    v_roll := floor(random() * 100)::int + 1;
    v_rarity := case
      when v_roll <= 55 then 1
      when v_roll <= 83 then 2
      when v_roll <= 95 then 3
      else 4
    end;

    select *
    into v_card
    from public.cards c
    where c.group_id = v_group_id
      and c.rarity = v_rarity
    order by random()
    limit 1;

    if not found then
      select *
      into v_card
      from public.cards c
      where c.group_id = v_group_id
        and c.rarity between 1 and 4
      order by random()
      limit 1;
    end if;

    if not found then
      raise exception 'This group has no cards to pull';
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
      v_gained := 0;
    else
      update public.owned_cards
      set count = count + 1
      where player_id = v_uid
        and card_id = v_card.id;
      v_duplicate := true;
      v_gained := case v_card.rarity
        when 1 then 1
        when 2 then 3
        when 3 then 8
        when 4 then 20
        else 0
      end;
      v_dust := v_dust + v_gained;
    end if;

    v_pulls := v_pulls || jsonb_build_array(
      jsonb_build_object(
        'card_id', v_card.id,
        'name', v_card.name,
        'rarity', v_card.rarity,
        'group_id', v_card.group_id,
        'group_name', v_card.group_name,
        'accent', v_card.accent,
        'duplicate', v_duplicate,
        'stardust_gained', v_gained
      )
    );
  end loop;

  update public.players
  set
    stardust = stardust + v_dust,
    packs_opened_today = v_opened + 1,
    packs_reset_on = v_today
  where id = v_uid
  returning stardust into v_stardust;

  return jsonb_build_object(
    'stardust', v_stardust,
    'packs_left', 3 - (v_opened + 1),
    'pulls', v_pulls
  );
end;
$$;

create or replace function public.craft_card(card_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_card public.cards%rowtype;
  v_cost int;
  v_stardust int;
begin
  if v_uid is null then
    raise exception 'Sign in to craft a card';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before crafting';
  end if;

  select *
  into v_card
  from public.cards c
  where c.id = craft_card.card_id;

  if not found then
    raise exception 'Unknown card';
  end if;

  if v_card.rarity = 5 then
    raise exception 'Legendary cards are claimed, not crafted';
  end if;

  if exists (
    select 1
    from public.owned_cards oc
    where oc.player_id = v_uid
      and oc.card_id = v_card.id
  ) then
    raise exception 'You already own this card';
  end if;

  v_cost := case v_card.rarity
    when 1 then 10
    when 2 then 25
    when 3 then 60
    when 4 then 150
    else 0
  end;

  if v_player.stardust < v_cost then
    raise exception 'Not enough stardust';
  end if;

  update public.players
  set stardust = stardust - v_cost
  where id = v_uid
  returning stardust into v_stardust;

  insert into public.owned_cards (player_id, card_id, count)
  values (v_uid, v_card.id, 1);

  return jsonb_build_object(
    'stardust', v_stardust,
    'card_id', v_card.id
  );
end;
$$;

create or replace function public.claim_legendary(group_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_card public.cards%rowtype;
  v_missing boolean;
begin
  if v_uid is null then
    raise exception 'Sign in to claim a legendary';
  end if;

  select *
  into v_player
  from public.players
  where id = v_uid
  for update;

  if not found then
    raise exception 'Create your album before claiming';
  end if;

  select *
  into v_card
  from public.cards c
  where c.group_id = claim_legendary.group_id
    and c.rarity = 5
  limit 1;

  if not found then
    raise exception 'This group has no legendary card';
  end if;

  if exists (
    select 1
    from public.owned_cards oc
    where oc.player_id = v_uid
      and oc.card_id = v_card.id
  ) then
    raise exception 'You already claimed this legendary';
  end if;

  select exists (
    select 1
    from public.cards c
    where c.group_id = claim_legendary.group_id
      and c.rarity between 1 and 4
      and not exists (
        select 1
        from public.owned_cards oc
        where oc.player_id = v_uid
          and oc.card_id = c.id
      )
  )
  into v_missing;

  if v_missing or not exists (
    select 1
    from public.cards c
    where c.group_id = claim_legendary.group_id
      and c.rarity between 1 and 4
  ) then
    raise exception 'Collect every 1 to 4 star card in this group first';
  end if;

  perform set_config('app.allow_legendary', 'on', true);

  insert into public.owned_cards (player_id, card_id, count)
  values (v_uid, v_card.id, 1);

  return jsonb_build_object(
    'stardust', v_player.stardust,
    'card_id', v_card.id
  );
end;
$$;

revoke all on function public.reject_direct_legendary() from public, anon, authenticated;
revoke all on function public.open_pack() from public, anon;
revoke all on function public.craft_card(text) from public, anon;
revoke all on function public.claim_legendary(text) from public, anon;

grant execute on function public.open_pack() to authenticated;
grant execute on function public.craft_card(text) to authenticated;
grant execute on function public.claim_legendary(text) to authenticated;

comment on function public.open_pack() is
  'Opens one 5-card pack for the signed-in player. 5-star cards are never pulled.';
comment on function public.craft_card(text) is
  'Spends stardust on one missing 1-4 star card for the signed-in player.';
comment on function public.claim_legendary(text) is
  'Grants the group 5-star card after every 1-4 star card in that group is owned.';

insert into public.cards (id, group_id, group_name, name, rarity, accent) values
  ('newjeans-minji-1', 'newjeans', 'NewJeans', 'Minji', 1, '#f0a7c0'),
  ('newjeans-hanni-1', 'newjeans', 'NewJeans', 'Hanni', 1, '#f3b892'),
  ('newjeans-danielle-1', 'newjeans', 'NewJeans', 'Danielle', 1, '#f0d78a'),
  ('newjeans-haerin-1', 'newjeans', 'NewJeans', 'Haerin', 1, '#9fcfb8'),
  ('newjeans-hyein-1', 'newjeans', 'NewJeans', 'Hyein', 1, '#9eb7ef'),
  ('newjeans-minji-2', 'newjeans', 'NewJeans', 'Minji Stage', 2, '#f0a7c0'),
  ('newjeans-hanni-2', 'newjeans', 'NewJeans', 'Hanni Stage', 2, '#f3b892'),
  ('newjeans-danielle-2', 'newjeans', 'NewJeans', 'Danielle Stage', 2, '#f0d78a'),
  ('newjeans-haerin-2', 'newjeans', 'NewJeans', 'Haerin Stage', 2, '#9fcfb8'),
  ('newjeans-minji-3', 'newjeans', 'NewJeans', 'Minji Unit', 3, '#f0a7c0'),
  ('newjeans-hyein-3', 'newjeans', 'NewJeans', 'Hyein Unit', 3, '#9eb7ef'),
  ('newjeans-danielle-3', 'newjeans', 'NewJeans', 'Danielle Unit', 3, '#f0d78a'),
  ('newjeans-haerin-4', 'newjeans', 'NewJeans', 'Haerin Signature', 4, '#9fcfb8'),
  ('newjeans-hanni-4', 'newjeans', 'NewJeans', 'Hanni Signature', 4, '#f3b892'),
  ('newjeans-legendary', 'newjeans', 'NewJeans', 'NewJeans', 5, '#e6cb8a');

notify pgrst, 'reload schema';
