-- The task and its alarm stay in step, in both directions. One transaction, rolled back.
--
--   supabase db query --linked -f supabase/tests/tasks.test.sql
--
-- Every row of the result must say PASS.

begin;

create temp table results (n serial primary key, name text not null, expected text, actual text);
grant all on results to authenticated;
grant usage on sequence results_n_seq to authenticated;

create function pg_temp.chk(p_name text, p_expected text, p_actual text) returns void language sql as $$
  insert into pg_temp.results (name, expected, actual) values (p_name, p_expected, p_actual);
$$;

insert into auth.users (id, aud, role, email) values
  ('cccccccc-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'tasks@example.invalid');
do $$
begin
  perform set_config('request.jwt.claim.sub', 'cccccccc-0000-4000-8000-000000000001', true);
  perform set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000001","role":"authenticated"}', true);
end;
$$;
set local role authenticated;

create function pg_temp.alarm() returns text language sql as $$
  select coalesce((select format('%s|%s|%s', title, to_char(start_at at time zone 'utc', 'MM-DD HH24:MI'), active)
    from public.events where task_id = 'cccccccc-0000-4000-8000-0000000000a1'), 'none');
$$;
create function pg_temp.is_done() returns text language sql as $$
  select (done_at is not null)::text from public.tasks where id = 'cccccccc-0000-4000-8000-0000000000a1';
$$;

insert into public.tasks (id, title) values ('cccccccc-0000-4000-8000-0000000000a1', 'Post the parcel');
select pg_temp.chk('an unscheduled task has no alarm', 'none', pg_temp.alarm());

update public.tasks set scheduled_on = '2027-03-01';
select pg_temp.chk('a day without a time has no alarm', 'none', pg_temp.alarm());

update public.tasks set scheduled_at = '2027-03-01T09:00:00Z';
select pg_temp.chk('a time makes an alarm', 'Post the parcel|03-01 09:00|t', pg_temp.alarm());

update public.tasks set title = 'Post both parcels', scheduled_at = '2027-03-01T10:30:00Z';
select pg_temp.chk('an edit moves and renames it', 'Post both parcels|03-01 10:30|t', pg_temp.alarm());

update public.tasks set scheduled_on = null, scheduled_at = null;
select pg_temp.chk('unscheduling switches it off', 'Post both parcels|03-01 10:30|f', pg_temp.alarm());

update public.tasks set scheduled_on = '2027-03-02', scheduled_at = '2027-03-02T10:30:00Z';
select pg_temp.chk('scheduling again reuses the alarm', '1|Post both parcels|03-02 10:30|t',
  (select count(*) from public.events where task_id is not null)::text || '|' || pg_temp.alarm());

insert into public.completions (event_id, occurrence_at, status)
  select id, start_at, 'done' from public.events where task_id is not null;
select pg_temp.chk('Done on the alarm finishes the task', 'true', pg_temp.is_done());
select pg_temp.chk('a finished task does not ring', 'Post both parcels|03-02 10:30|f', pg_temp.alarm());

insert into public.misses (event_id, occurrence_at, reason)
  select id, start_at, 'work' from public.events where task_id is not null;
select pg_temp.chk('"didn''t do it" opens it again', 'false', pg_temp.is_done());

update public.tasks set active = false;
select pg_temp.chk('deleting switches the alarm off', 'Post both parcels|03-02 10:30|f', pg_temp.alarm());

reset role;
select n, name, expected, actual, case when expected is not distinct from actual then 'PASS' else 'FAIL' end as result
from pg_temp.results
order by n;

rollback;
