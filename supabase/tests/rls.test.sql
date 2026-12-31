-- Two signed-in users, A and B: nothing of A's can be read, changed, deleted or linked to by B, and a signed-out caller
-- (anon) reaches nothing. Everything runs in one transaction that is rolled back.
--
--   supabase db query --linked -f supabase/tests/rls.test.sql
--
-- Every row of the result must say PASS.

begin;

create temp table results (n serial primary key, name text not null, expected text, actual text);
grant all on results to anon, authenticated;
grant usage on sequence results_n_seq to anon, authenticated;

create function pg_temp.chk(p_name text, p_expected text, p_actual text) returns void language sql as $$
  insert into pg_temp.results (name, expected, actual) values (p_name, p_expected, p_actual);
$$;

-- Runs p_sql; returns the number of rows it touched, or 'refused' when the database would not run it.
create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare
  v_count bigint;
begin
  execute p_sql;
  get diagnostics v_count = row_count;
  return v_count::text;
exception when others then
  return 'refused';
end;
$$;

create function pg_temp.sign_in(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
end;
$$;

insert into auth.users (id, aud, role, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'rls-a@example.invalid'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'rls-b@example.invalid');

-- What each user owns --------------------------------------------------------------------------------------------
set local role authenticated;

select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.events (id, title, start_at, repeat_unit) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', 'A walk', now(), 'day');
insert into public.completions (event_id, occurrence_at, status) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', now(), 'done');
insert into public.misses (event_id, occurrence_at, reason) values
  ('aaaaaaaa-0000-4000-8000-0000000000e1', now() - interval '1 day', 'work');

insert into public.tasks (id, title) values ('aaaaaaaa-0000-4000-8000-0000000000a1', 'A buys milk');
insert into public.goals (id, title, deadline) values ('aaaaaaaa-0000-4000-8000-0000000000b1', 'A runs far', '2027-06-01');
insert into public.agent_changes (command, summary, ops) values ('add_tasks', 'A buys milk', '[{}]');

select pg_temp.sign_in('bbbbbbbb-0000-4000-8000-000000000002');
insert into public.events (id, title, start_at) values ('bbbbbbbb-0000-4000-8000-0000000000e1', 'B walk', now());
insert into public.tasks (id, title) values ('bbbbbbbb-0000-4000-8000-0000000000a1', 'B buys milk');
insert into public.goals (id, title, deadline) values ('bbbbbbbb-0000-4000-8000-0000000000b1', 'B runs far', '2027-06-01');
insert into public.agent_changes (command, summary, ops) values ('add_tasks', 'B buys milk', '[{}]');

-- Signed in as B: A's rows do not exist ----------------------------------------------------------------------------
select pg_temp.chk('B sees no row of A in ' || t, '0',
  pg_temp.try(format('select 1 from public.%I where user_id = %L', t, 'aaaaaaaa-0000-4000-8000-000000000001')))
from unnest(array['events', 'completions', 'misses', 'settings', 'tasks', 'agent_changes', 'goals']) as t;

select pg_temp.chk('B changes no row of A in ' || t, '0',
  pg_temp.try(format('update public.%I set %I = %I where user_id = %L', t, c, c, 'aaaaaaaa-0000-4000-8000-000000000001')))
from (values ('events', 'title'), ('completions', 'status'), ('misses', 'reason'), ('tasks', 'title'), ('agent_changes', 'undone_at'), ('goals', 'title'), ('settings', 'timezone')) as v(t, c);

select pg_temp.chk('B deletes no row of A in ' || t, '0',
  pg_temp.try(format('delete from public.%I where user_id = %L', t, 'aaaaaaaa-0000-4000-8000-000000000001')))
from unnest(array['events', 'completions', 'misses', 'tasks', 'agent_changes', 'goals']) as t;

-- Rows of B that would point at A's, or claim to be A's -------------------------------------------------------------
select pg_temp.chk('B cannot ' || what, 'refused', pg_temp.try(sql))
from (values
  ('add an alarm as A',
   $q$insert into public.events (user_id, title, start_at) values ('aaaaaaaa-0000-4000-8000-000000000001', 'x', now())$q$),
  ('complete an alarm of A',
   $q$insert into public.completions (event_id, occurrence_at, status) values ('aaaaaaaa-0000-4000-8000-0000000000e1', now() + interval '1 day', 'done')$q$),
  ('record a miss on an alarm of A',
   $q$insert into public.misses (event_id, occurrence_at, reason) values ('aaaaaaaa-0000-4000-8000-0000000000e1', now() + interval '1 day', 'work')$q$),
  ('hand an alarm to A',
   $q$update public.events set user_id = 'aaaaaaaa-0000-4000-8000-000000000001' where id = 'bbbbbbbb-0000-4000-8000-0000000000e1'$q$),
  ('link an alarm to a task of A',
   $q$update public.events set task_id = 'aaaaaaaa-0000-4000-8000-0000000000a1' where id = 'bbbbbbbb-0000-4000-8000-0000000000e1'$q$),
  ('add a task as A',
   $q$insert into public.tasks (user_id, title) values ('aaaaaaaa-0000-4000-8000-000000000001', 'x')$q$),
  ('hand a task to A',
   $q$update public.tasks set user_id = 'aaaaaaaa-0000-4000-8000-000000000001' where id = 'bbbbbbbb-0000-4000-8000-0000000000a1'$q$),
  ('add a goal as A',
   $q$insert into public.goals (user_id, title, deadline) values ('aaaaaaaa-0000-4000-8000-000000000001', 'x', '2027-06-01')$q$),
  ('hand a goal to A',
   $q$update public.goals set user_id = 'aaaaaaaa-0000-4000-8000-000000000001' where id = 'bbbbbbbb-0000-4000-8000-0000000000b1'$q$),
  ('link an alarm to a goal of A',
   $q$update public.events set goal_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' where id = 'bbbbbbbb-0000-4000-8000-0000000000e1'$q$),
  ('add an alarm for a goal of A',
   $q$insert into public.events (title, start_at, goal_id) values ('x', now(), 'aaaaaaaa-0000-4000-8000-0000000000b1')$q$),
  ('link a task to a goal of A',
   $q$update public.tasks set goal_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' where id = 'bbbbbbbb-0000-4000-8000-0000000000a1'$q$),
  ('add a task for a goal of A',
   $q$insert into public.tasks (title, goal_id) values ('x', 'aaaaaaaa-0000-4000-8000-0000000000b1')$q$),
  ('record 60 percent',
   $q$insert into public.completions (event_id, occurrence_at, status, percent) values ('bbbbbbbb-0000-4000-8000-0000000000e1', now(), 'done', 60)$q$),
  ('add a change as A',
   $q$insert into public.agent_changes (user_id, command, summary, ops) values ('aaaaaaaa-0000-4000-8000-000000000001', 'x', 'x', '[{}]')$q$),
  ('rewrite what a change did',
   $q$update public.agent_changes set ops = '[{"table":"events"}]'$q$),
  ('set an unknown alarm level',
   $q$update public.events set alarm_level = 'loud' where id = 'bbbbbbbb-0000-4000-8000-0000000000e1'$q$)
) as v(what, sql);

-- What B may do with its own ---------------------------------------------------------------------------------------
select pg_temp.chk('B can ' || what, '1', pg_temp.try(sql))
from (values
  ('link its alarm to its goal',
   $q$update public.events set goal_id = 'bbbbbbbb-0000-4000-8000-0000000000b1', min_version = '10 minutes' where id = 'bbbbbbbb-0000-4000-8000-0000000000e1'$q$),
  ('link its task to its goal',
   $q$update public.tasks set goal_id = 'bbbbbbbb-0000-4000-8000-0000000000b1' where id = 'bbbbbbbb-0000-4000-8000-0000000000a1'$q$),
  ('record half of it',
   $q$insert into public.completions (event_id, occurrence_at, status, percent, partial_reason) values ('bbbbbbbb-0000-4000-8000-0000000000e1', now(), 'done', 50, 'Short on time')$q$)
) as v(what, sql);

-- Signed out --------------------------------------------------------------------------------------------------------
reset role;
set local role anon;
select pg_temp.sign_in('00000000-0000-4000-8000-000000000000');
select pg_temp.chk('anon cannot read ' || t, 'refused', pg_temp.try(format('select 1 from public.%I', t)))
from unnest(array['events', 'completions', 'misses', 'settings', 'tasks', 'agent_changes', 'goals']) as t;

reset role;
select n, name, expected, actual, case when expected is not distinct from actual then 'PASS' else 'FAIL' end as result
from pg_temp.results
order by n;

rollback;
