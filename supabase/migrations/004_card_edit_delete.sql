-- Run this once in the Supabase SQL editor, after 002_admin_images.sql.
-- Admins can remove a card even when players own it. That also removes
-- the card from every album. Editing a card keeps the same id, so
-- ownership stays attached to it.

alter table public.owned_cards
  drop constraint if exists owned_cards_card_id_fkey;

alter table public.owned_cards
  add constraint owned_cards_card_id_fkey
  foreign key (card_id)
  references public.cards (id)
  on delete cascade;

create or replace function public.delete_card(card_id text)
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

  if not public.is_admin() then
    raise exception 'Only the admin can remove cards';
  end if;

  if not exists (select 1 from public.cards where id = delete_card.card_id) then
    raise exception 'That card is already gone';
  end if;

  delete from public.owned_cards
  where owned_cards.card_id = delete_card.card_id;

  delete from public.cards
  where id = delete_card.card_id;
end;
$$;

revoke all on function public.delete_card(text) from public, anon;
grant execute on function public.delete_card(text) to authenticated;

comment on function public.delete_card(text) is
  'Removes a catalog card and every album copy of it. Admin only.';

notify pgrst, 'reload schema';
