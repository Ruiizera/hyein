-- Edit a trivia question.
-- Run this once in the Supabase SQL editor, after 005_trivia.sql.

create or replace function public.update_trivia(
  p_question_id uuid,
  p_prompt text,
  p_choices text[],
  p_answer int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prompt text := btrim(coalesce(p_prompt, ''));
  v_choices text[];
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the admin can edit trivia';
  end if;

  if char_length(v_prompt) < 1 or char_length(v_prompt) > 200 then
    raise exception 'Use a question between 1 and 200 characters';
  end if;

  select coalesce(array_agg(trimmed order by ord), '{}')
  into v_choices
  from (
    select btrim(choice) as trimmed, ord
    from unnest(coalesce(p_choices, '{}')) with ordinality as item(choice, ord)
  ) cleaned;

  v_count := cardinality(v_choices);
  if v_count < 2 or v_count > 4 then
    raise exception 'Add 2 to 4 choices';
  end if;

  if exists (
    select 1
    from unnest(v_choices) as choice
    where char_length(choice) < 1 or char_length(choice) > 80
  ) then
    raise exception 'Each choice needs 1 to 80 characters';
  end if;

  if (
    select count(distinct lower(choice))
    from unnest(v_choices) as choice
  ) <> v_count then
    raise exception 'Each choice has to be different';
  end if;

  if p_answer is null or p_answer < 0 or p_answer >= v_count then
    raise exception 'Mark one choice as the answer';
  end if;

  update public.trivia_questions
  set
    prompt = v_prompt,
    choices = v_choices,
    answer_index = p_answer
  where id = p_question_id;

  if not found then
    raise exception 'That question is already gone';
  end if;

  update public.players
  set trivia_question_id = null
  where trivia_question_id = p_question_id;
end;
$$;

revoke all on function public.update_trivia(uuid, text, text[], int) from public, anon;
grant execute on function public.update_trivia(uuid, text, text[], int) to authenticated;

comment on function public.update_trivia(uuid, text, text[], int) is
  'Replaces a trivia question. Players who currently have it open get a fresh copy.';

notify pgrst, 'reload schema';
