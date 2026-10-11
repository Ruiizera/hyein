-- Pack shop and marketplace.
-- Run this once in the Supabase SQL editor, after 001_init.sql and 002_admin_images.sql.
--
-- Each player can buy 5 packs of each tier per day: common, uncommon, rare, legendary.
-- A higher tier is more likely to pull a higher star. Packs never contain a 5★ card.
-- The marketplace lists up to 8 random 1★–4★ cards at random prices. Every player sees
-- the same board, and a listing leaves when someone buys it. Both restock at midnight UTC.

create table public.market_listings (
  id uuid primary key default gen_random_uuid(),
  listed_on date not null,
  card_id text not null references public.cards (id) on delete cascade,
  price int not null check (price > 0),
  buyer_id uuid references public.players (id),
  created_at timestamptz not null default now()
);

create index market_listings_day_idx on public.market_listings (listed_on);

create table public.pack_stock (
  player_id uuid not null references public.players (id) on delete cascade,
  tier text not null check (tier in ('common', 'uncommon', 'rare', 'legendary')),
  stock_on date not null,
  remaining int not null default 5 check (remaining between 0 and 5),
  primary key (player_id, tier, stock_on)
);

alter table public.market_listings enable row level security;
alter table public.pack_stock enable row level security;

revoke all on table public.market_listings from anon, authenticated;
revoke all on table public.pack_stock from anon, authenticated;

create or replace function public.shop_pack_price(p_tier text)
returns int
language sql
immutable
set search_path = public
as $$
  select case p_tier
    when 'common' then 10
    when 'uncommon' then 25
    when 'rare' then 60
    when 'legendary' then 120
    else null
  end;
$$;

-- Display odds. Keep the thresholds in shop_pack_rarity() equal to these percents.
create or replace function public.shop_pack_odds(p_tier text)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case p_tier
    when 'common' then
      '[{"rarity":1,"percent":50},{"rarity":2,"percent":30},{"rarity":3,"percent":14},{"rarity":4,"percent":6}]'::jsonb
    when 'uncommon' then
      '[{"rarity":1,"percent":35},{"rarity":2,"percent":35},{"rarity":3,"percent":20},{"rarity":4,"percent":10}]'::jsonb
    when 'rare' then
      '[{"rarity":1,"percent":20},{"rarity":2,"percent":30},{"rarity":3,"percent":30},{"rarity":4,"percent":20}]'::jsonb
    when 'legendary' then
      '[{"rarity":1,"percent":8},{"rarity":2,"percent":18},{"rarity":3,"percent":34},{"rarity":4,"percent":40}]'::jsonb
    else null
  end;
$$;

create or replace function public.shop_pack_rarity(p_tier text)
returns int
language plpgsql
volatile
set search_path = public
as $$
declare
  v_roll int := floor(random() * 100)::int + 1;
begin
  return case p_tier
    when 'common' then
      case
        when v_roll <= 50 then 1
        when v_roll <= 80 then 2
        when v_roll <= 94 then 3
        else 4
      end
    when 'uncommon' then
      case
        when v_roll <= 35 then 1
        when v_roll <= 70 then 2
        when v_roll <= 90 then 3
        else 4
      end
    when 'rare' then
      case
        when v_roll <= 20 then 1
        when v_roll <= 50 then 2
        when v_roll <= 80 then 3
        else 4
      end
    when 'legendary' then
      case
        when v_roll <= 8 then 1
        when v_roll <= 26 then 2
        when v_roll <= 60 then 3
        else 4
      end
    else null
  end;
end;
$$;

create or replace function public.give_card(p_player uuid, p_card_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_card public.cards%rowtype;
  v_existing int;
  v_duplicate boolean;
  v_gained int;
begin
  select *
  into v_card
  from public.cards
  where id = p_card_id;

  if not found then
    raise exception 'Unknown card';
  end if;

  if v_card.rarity = 5 then
    raise exception 'Legendary cards are claimed, not bought';
  end if;

  select oc.count
  into v_existing
  from public.owned_cards oc
  where oc.player_id = p_player
    and oc.card_id = v_card.id;

  if not found then
    insert into public.owned_cards (player_id, card_id, count)
    values (p_player, v_card.id, 1);
    v_duplicate := false;
    v_gained := 0;
  else
    update public.owned_cards
    set count = count + 1
    where player_id = p_player
      and card_id = v_card.id;
    v_duplicate := true;
    v_gained := case v_card.rarity
      when 1 then 1
      when 2 then 3
      when 3 then 8
      when 4 then 20
      else 0
    end;
  end if;

  return jsonb_build_object(
    'card_id', v_card.id,
    'name', v_card.name,
    'rarity', v_card.rarity,
    'group_id', v_card.group_id,
    'group_name', v_card.group_name,
    'accent', v_card.accent,
    'duplicate', v_duplicate,
    'stardust_gained', v_gained
  );
end;
$$;

create or replace function public.ensure_shop(p_player uuid, p_today date)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(4100411);

  if not exists (
    select 1
    from public.market_listings
    where listed_on = p_today
  ) then
    insert into public.market_listings (listed_on, card_id, price)
    select
      p_today,
      c.id,
      case c.rarity
        when 1 then 6 + floor(random() * 9)::int
        when 2 then 16 + floor(random() * 19)::int
        when 3 then 40 + floor(random() * 41)::int
        else 100 + floor(random() * 81)::int
      end
    from public.cards c
    where c.rarity between 1 and 4
    order by random()
    limit 8;
  end if;

  insert into public.pack_stock (player_id, tier, stock_on, remaining)
  select p_player, tier, p_today, 5
  from (values ('common'), ('uncommon'), ('rare'), ('legendary')) as tiers (tier)
  on conflict (player_id, tier, stock_on) do nothing;
end;
$$;

create or replace function public.shop_board()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (timezone('utc', now()))::date;
  v_packs jsonb;
  v_listings jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in to open the shop';
  end if;

  if not exists (select 1 from public.players where id = v_uid) then
    raise exception 'Create your album before opening the shop';
  end if;

  perform public.ensure_shop(v_uid, v_today);

  select jsonb_agg(offer order by sort_order)
  into v_packs
  from (
    select
      case s.tier
        when 'common' then 1
        when 'uncommon' then 2
        when 'rare' then 3
        else 4
      end as sort_order,
      jsonb_build_object(
        'tier', s.tier,
        'price', public.shop_pack_price(s.tier),
        'stock_left', s.remaining,
        'odds', public.shop_pack_odds(s.tier)
      ) as offer
    from public.pack_stock s
    where s.player_id = v_uid
      and s.stock_on = v_today
  ) packs;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'card_id', c.id,
        'name', c.name,
        'rarity', c.rarity,
        'group_id', c.group_id,
        'group_name', c.group_name,
        'accent', c.accent,
        'image_url', c.image_url,
        'price', l.price,
        'sold', l.buyer_id is not null,
        'buyer_name', p.display_name
      )
      order by (l.buyer_id is not null), c.rarity desc, l.price
    ),
    '[]'::jsonb
  )
  into v_listings
  from public.market_listings l
  join public.cards c on c.id = l.card_id
  left join public.players p on p.id = l.buyer_id
  where l.listed_on = v_today;

  return jsonb_build_object(
    'packs', coalesce(v_packs, '[]'::jsonb),
    'listings', v_listings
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

  return jsonb_build_object(
    'stardust', v_stardust,
    'card_id', v_pull ->> 'card_id',
    'name', v_pull ->> 'name',
    'duplicate', coalesce((v_pull ->> 'duplicate')::boolean, false)
  );
end;
$$;

revoke all on function public.shop_pack_price(text) from public, anon, authenticated;
revoke all on function public.shop_pack_odds(text) from public, anon, authenticated;
revoke all on function public.shop_pack_rarity(text) from public, anon, authenticated;
revoke all on function public.give_card(uuid, text) from public, anon, authenticated;
revoke all on function public.ensure_shop(uuid, date) from public, anon, authenticated;
revoke all on function public.shop_board() from public, anon;
revoke all on function public.buy_shop_pack(text) from public, anon;
revoke all on function public.buy_market_card(uuid) from public, anon;

grant execute on function public.shop_board() to authenticated;
grant execute on function public.buy_shop_pack(text) to authenticated;
grant execute on function public.buy_market_card(uuid) to authenticated;

comment on function public.shop_board() is
  'Today''s pack stock for the signed-in player and the shared market board.';
comment on function public.buy_shop_pack(text) is
  'Buys one 5-card shop pack. 5-star cards are never pulled.';
comment on function public.buy_market_card(uuid) is
  'Buys one shared market listing for the signed-in player.';

notify pgrst, 'reload schema';
