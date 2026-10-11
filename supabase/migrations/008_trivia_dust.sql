-- Raise trivia payout to 50–100 dust.
-- Run this once in the Supabase SQL editor if 005_trivia.sql was already applied.
-- Keep the range in sync with TRIVIA_DUST_MIN and TRIVIA_DUST_MAX in src/lib/game.ts.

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

comment on function public.answer_trivia(uuid, int) is
  'Answers the current question. A correct answer pays 50-100 dust. The next question waits 5 minutes.';

notify pgrst, 'reload schema';
