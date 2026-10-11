-- Claiming a group's 5★ spends the completed 1★–4★ set.
-- Run this once in the Supabase SQL editor, after 001_init.sql.
-- One copy of each 1★–4★ card in the group is removed. Extra copies stay.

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

  -- count cannot drop to 0, so single copies are deleted and stacks are decremented.
  delete from public.owned_cards oc
  using public.cards c
  where oc.player_id = v_uid
    and oc.card_id = c.id
    and c.group_id = claim_legendary.group_id
    and c.rarity between 1 and 4
    and oc.count = 1;

  update public.owned_cards oc
  set count = oc.count - 1
  from public.cards c
  where oc.player_id = v_uid
    and oc.card_id = c.id
    and c.group_id = claim_legendary.group_id
    and c.rarity between 1 and 4;

  perform set_config('app.allow_legendary', 'on', true);

  insert into public.owned_cards (player_id, card_id, count)
  values (v_uid, v_card.id, 1);

  return jsonb_build_object(
    'stardust', v_player.stardust,
    'card_id', v_card.id
  );
end;
$$;

comment on function public.claim_legendary(text) is
  'Spends one copy of every 1-4 star card in the group, then grants that group''s 5-star card.';
