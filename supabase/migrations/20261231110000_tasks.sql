-- To-dos and things to buy (v0.4, phase 2).
--
-- One table, two lists (`list` = 'todo' or 'buy') with the same behaviour. A task is unscheduled (no date), on a day
-- (scheduled_on) or at a time (scheduled_on and scheduled_at). A task with a time rings: a trigger keeps one ordinary
-- one-off alarm in `events`, linked by events.task_id, in step with it. So the schedule, the engines and every installed
-- older version need no new code path, and a task made anywhere (app, CLI, MCP server) rings the same.
--
--   task open with a time      -> its alarm exists and is active, with the task's title, notes, time, level and length
--   done, deleted, no time     -> its alarm is switched off (never deleted: completions keep their event)
--   its alarm is done in full  -> the task is done; a later "didn't do it" opens it again
--
-- The triggers run as the caller (security invoker), so RLS holds inside them too.
--
-- Apps from before this migration keep working: they see the linked alarms as plain one-off alarms.
--
-- Down (manual): drop trigger completions_finish_task on public.completions; drop trigger misses_reopen_task on public.misses;
--                drop function private.finish_task_of_completion(); drop function private.reopen_task_of_miss();
--                alter table public.events drop column task_id;   -- after recreating events_insert and events_update as in
--                                                                 -- the exams_and_revision migration
--                drop table public.tasks; drop function private.sync_task_alarm();

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list text not null default 'todo' check (list in ('todo', 'buy')),
  title text not null check (length(btrim(title)) between 1 and 120),
  notes text check (notes is null or length(notes) <= 2000),
  -- The day in the person's time zone; scheduled_at is the instant, when there is a time.
  scheduled_on date,
  scheduled_at timestamptz,
  alarm_level text check (alarm_level in ('hard', 'normal', 'soft')),
  duration_min integer check (duration_min between 1 and 1440),
  deadline_at timestamptz,
  done_at timestamptz,
  -- Delete = set false, like events.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_time_needs_day check (scheduled_at is null or scheduled_on is not null)
);

create index tasks_user_id_idx on public.tasks (user_id) where active;

create trigger tasks_set_updated_at
before update on public.tasks
for each row execute function private.set_updated_at();

alter table public.tasks enable row level security;

revoke all on public.tasks from anon;
revoke truncate, references, trigger on public.tasks from authenticated;
grant select, insert, update, delete on public.tasks to authenticated;

create policy tasks_select on public.tasks for select to authenticated
  using (user_id = (select auth.uid()));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy tasks_update on public.tasks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy tasks_delete on public.tasks for delete to authenticated
  using (user_id = (select auth.uid()));

alter publication supabase_realtime add table public.tasks;

-- The alarm of a task. Unique, so two devices can never give one task two alarms.
alter table public.events add column task_id uuid references public.tasks (id) on delete set null;
create unique index events_task_id_unique on public.events (task_id);

-- Foreign key checks ignore RLS, so the policies check that the task is the caller's own (tasks policies never look at
-- events, so this cannot recurse). The rest is as in the exams_and_revision migration.
drop policy events_insert on public.events;
drop policy events_update on public.events;

create policy events_insert on public.events for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (exam_id is null or exists (select 1 from public.exams x where x.id = exam_id))
    and (catch_up_of is null or rls.owns_event(catch_up_of))
    and (task_id is null or exists (select 1 from public.tasks t where t.id = task_id))
  );
create policy events_update on public.events for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (exam_id is null or exists (select 1 from public.exams x where x.id = exam_id))
    and (catch_up_of is null or rls.owns_event(catch_up_of))
    and (task_id is null or exists (select 1 from public.tasks t where t.id = task_id))
  );

create function private.sync_task_alarm()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.active and new.done_at is null and new.scheduled_at is not null then
    insert into public.events (user_id, title, notes, start_at, duration_min, alarm_level, active, task_id)
    values (new.user_id, new.title, new.notes, new.scheduled_at, coalesce(new.duration_min, 15), new.alarm_level, true, new.id)
    on conflict (task_id) do update set
      title = excluded.title,
      notes = excluded.notes,
      start_at = excluded.start_at,
      duration_min = excluded.duration_min,
      alarm_level = excluded.alarm_level,
      active = true
    where (events.title, events.notes, events.start_at, events.duration_min, events.alarm_level, events.active)
      is distinct from (excluded.title, excluded.notes, excluded.start_at, excluded.duration_min, excluded.alarm_level, true);
  else
    update public.events set active = false where task_id = new.id and active;
  end if;
  return null;
end;
$$;

create trigger tasks_sync_alarm
after insert or update on public.tasks
for each row execute function private.sync_task_alarm();

-- Done on the alarm screen, on any device. A partial completion (percent, added later) leaves the task open; read
-- through jsonb so this function does not depend on that column.
create function private.finish_task_of_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce((to_jsonb(new) ->> 'percent')::integer, 100) >= 100 then
    update public.tasks t set done_at = coalesce(new.done_at, now())
    from public.events e
    where e.id = new.event_id and t.id = e.task_id and t.done_at is null;
  end if;
  return null;
end;
$$;

create trigger completions_finish_task
after insert or update on public.completions
for each row execute function private.finish_task_of_completion();

create function private.reopen_task_of_miss()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.tasks t set done_at = null
  from public.events e
  where e.id = new.event_id and t.id = e.task_id and t.done_at is not null;
  return null;
end;
$$;

create trigger misses_reopen_task
after insert or update on public.misses
for each row execute function private.reopen_task_of_miss();
