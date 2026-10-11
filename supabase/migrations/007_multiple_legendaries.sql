-- Run this once in the Supabase SQL editor, after 004_card_edit_delete.sql.
-- A group may have more than one 5★ card. Finishing every 1★–4★ card
-- lets the player choose one of those legendaries. Packs still never
-- include a 5★ card, and a second legendary cannot be claimed later.

drop index if exists public.cards_one_legendary_per_group;

drop function if exists public.claim_legendary(text);

create or replace function public.claim_legendary(card_id text)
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
  where c.id = claim_legendary.card_id
    and c.rarity = 5;

  if not found then
    raise exception 'That is not a legendary card';
  end if;

  if exists (
    select 1
    from public.owned_cards oc
    join public.cards owned_card on owned_card.id = oc.card_id
    where oc.player_id = v_uid
      and owned_card.group_id = v_card.group_id
      and owned_card.rarity = 5
  ) then
    raise exception 'You already chose a legendary for this group';
  end if;

  select exists (
    select 1
    from public.cards c
    where c.group_id = v_card.group_id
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
    where c.group_id = v_card.group_id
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

revoke all on function public.claim_legendary(text) from public, anon;
grant execute on function public.claim_legendary(text) to authenticated;

comment on function public.claim_legendary(text) is
  'Grants one chosen 5-star card after every 1-4 star card in its group is owned.';

notify pgrst, 'reload schema';
