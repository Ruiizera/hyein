-- Trivia.
-- Run this once in the Supabase SQL editor, after 002_admin_images.sql.
-- The admin writes questions from Catalog → Trivia.
-- A correct answer pays 50–100 dust at random. Keep that range in sync with
-- TRIVIA_DUST_MIN and TRIVIA_DUST_MAX in src/lib/game.ts.
-- Any answer, right or wrong, waits 5 minutes before the next question.

create table public.trivia_questions (
  id uuid primary key default gen_random_uuid(),
  prompt text not null,
  choices text[] not null,
  answer_index int not null,
  created_at timestamptz not null default now(),
  constraint trivia_prompt_len check (char_length(btrim(prompt)) between 1 and 200),
  constraint trivia_choice_count check (cardinality(choices) between 2 and 4),
  constraint trivia_answer_index check (answer_index >= 0 and answer_index < cardinality(choices))
);

alter table public.players
  add column if not exists trivia_ready_at timestamptz not null default now(),
  add column if not exists trivia_question_id uuid references public.trivia_questions (id) on delete set null;

alter table public.trivia_questions enable row level security;
revoke all on table public.trivia_questions from anon, authenticated;

create or replace function public.trivia_seconds_left(p_ready_at timestamptz)
returns int
language sql
stable
set search_path = public
as $$
  select greatest(0, ceil(extract(epoch from (p_ready_at - now())))::int);
$$;

create or replace function public.trivia_question_json(p_question public.trivia_questions)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'id', p_question.id,
    'prompt', p_question.prompt,
    'choices', to_jsonb(p_question.choices)
  );
$$;

create or replace function public.trivia_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_player public.players%rowtype;
  v_question public.trivia_questions%rowtype;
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
    return jsonb_build_object(
      'ready_at', v_player.trivia_ready_at,
      'seconds_left', public.trivia_seconds_left(v_player.trivia_ready_at),
      'question', null
    );
  end if;

  if v_player.trivia_question_id is not null then
    select *
    into v_question
    from public.trivia_questions
    where id = v_player.trivia_question_id;
  end if;

  if v_question.id is null then
    select *
    into v_question
    from public.trivia_questions
    order by random()
    limit 1;

    if v_question.id is null then
      return jsonb_build_object(
        'ready_at', v_player.trivia_ready_at,
        'seconds_left', 0,
        'question', null
      );
    end if;

    update public.players
    set trivia_question_id = v_question.id
    where id = v_uid;
  end if;

  return jsonb_build_object(
    'ready_at', v_player.trivia_ready_at,
    'seconds_left', 0,
    'question', public.trivia_question_json(v_question)
  );
end;
$$;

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

create or replace function public.list_trivia()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the admin can edit trivia';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'prompt', q.prompt,
        'choices', to_jsonb(q.choices),
        'answer_index', q.answer_index
      )
      order by q.created_at desc
    ),
    '[]'::jsonb
  )
  into v_rows
  from public.trivia_questions q;

  return v_rows;
end;
$$;

create or replace function public.create_trivia(p_prompt text, p_choices text[], p_answer int)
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

  insert into public.trivia_questions (prompt, choices, answer_index)
  values (v_prompt, v_choices, p_answer);
end;
$$;

create or replace function public.delete_trivia(p_question_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;

  if not public.is_admin() then
    raise exception 'Only the admin can edit trivia';
  end if;

  delete from public.trivia_questions
  where id = p_question_id;

  if not found then
    raise exception 'That question is already gone';
  end if;
end;
$$;

revoke all on function public.trivia_seconds_left(timestamptz) from public, anon, authenticated;
revoke all on function public.trivia_question_json(public.trivia_questions) from public, anon, authenticated;
revoke all on function public.trivia_state() from public, anon;
revoke all on function public.answer_trivia(uuid, int) from public, anon;
revoke all on function public.list_trivia() from public, anon;
revoke all on function public.create_trivia(text, text[], int) from public, anon;
revoke all on function public.delete_trivia(uuid) from public, anon;

grant execute on function public.trivia_state() to authenticated;
grant execute on function public.answer_trivia(uuid, int) to authenticated;
grant execute on function public.list_trivia() to authenticated;
grant execute on function public.create_trivia(text, text[], int) to authenticated;
grant execute on function public.delete_trivia(uuid) to authenticated;

comment on function public.trivia_state() is
  'The signed-in player''s current trivia question, or the cooldown if they answered in the last 5 minutes.';
comment on function public.answer_trivia(uuid, int) is
  'Answers the current question. A correct answer pays 50-100 dust. The next question waits 5 minutes.';

notify pgrst, 'reload schema';
