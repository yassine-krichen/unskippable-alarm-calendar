-- Honest tracking and goals (v0.4, phase 4).
--
-- completions.percent           how much was done: 25, 50, 75 or 100. Null means all of it, which is what every row
--                               written before this column says.
-- completions.partial_reason    why it was not all of it, in the person's words.
-- events.min_version            the smallest version that still counts, such as "10 minutes"; doing it is half a completion.
-- events.suggestion_snoozed_until   no suggestion about this habit before that day.
-- settings.stats_start          scores, streaks and ranks count from this day; null counts everything. Nothing is deleted.
-- goals                         a few goals, each with a day to reach it by and a number that says whether it was.
-- events.goal_id, tasks.goal_id the goal a habit or a to-do works towards.
--
-- Apps from before this migration keep working: they never name the new columns and read a partial completion as done.
--
-- Down (manual): alter table public.events drop column goal_id;   -- after recreating events_insert and events_update as in
--                                                                 -- the tasks migration
--                alter table public.tasks drop column goal_id;    -- after recreating tasks_insert and tasks_update as there
--                drop table public.goals;
--                alter table public.events drop column min_version, drop column suggestion_snoozed_until;
--                alter table public.completions drop column percent, drop column partial_reason;
--                alter table public.settings drop column stats_start;

alter table public.completions
  add column percent smallint constraint completions_percent_values check (percent in (25, 50, 75, 100)),
  add column partial_reason text constraint completions_partial_reason_length check (length(partial_reason) <= 500);

alter table public.settings add column stats_start date default '2027-01-01';
-- Column-level writes on settings, as for the prayer columns (pass_cap stays out of reach).
grant insert (stats_start) on public.settings to authenticated;
grant update (stats_start) on public.settings to authenticated;

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 120),
  notes text check (notes is null or length(notes) <= 2000),
  deadline date not null,
  -- double precision and not numeric, so every client reads a number and not a string.
  target_value double precision not null default 1 check (target_value > 0 and target_value <= 1000000),
  current_value double precision not null default 0 check (current_value >= 0 and current_value <= 1000000),
  unit text not null default '' check (length(unit) <= 20),
  done_at timestamptz,
  -- Delete = set false, like events.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index goals_user_id_idx on public.goals (user_id) where active;

create trigger goals_set_updated_at
before update on public.goals
for each row execute function private.set_updated_at();

alter table public.goals enable row level security;

revoke all on public.goals from anon;
revoke truncate, references, trigger on public.goals from authenticated;
grant select, insert, update, delete on public.goals to authenticated;

create policy goals_select on public.goals for select to authenticated
  using (user_id = (select auth.uid()));
create policy goals_insert on public.goals for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy goals_update on public.goals for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy goals_delete on public.goals for delete to authenticated
  using (user_id = (select auth.uid()));

alter publication supabase_realtime add table public.goals;

alter table public.events
  add column min_version text constraint events_min_version_length check (length(min_version) <= 200),
  add column suggestion_snoozed_until date,
  add column goal_id uuid references public.goals (id) on delete set null;
alter table public.tasks add column goal_id uuid references public.goals (id) on delete set null;

create index events_goal_id_idx on public.events (goal_id) where goal_id is not null;
create index tasks_goal_id_idx on public.tasks (goal_id) where goal_id is not null;

-- Foreign key checks ignore RLS, so the policies check that the goal is the caller's own (goals policies look at nothing
-- else, so this cannot recurse). The rest is as in the tasks migration.
drop policy events_insert on public.events;
drop policy events_update on public.events;

create policy events_insert on public.events for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (exam_id is null or exists (select 1 from public.exams x where x.id = exam_id))
    and (catch_up_of is null or rls.owns_event(catch_up_of))
    and (task_id is null or exists (select 1 from public.tasks t where t.id = task_id))
    and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  );
create policy events_update on public.events for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (exam_id is null or exists (select 1 from public.exams x where x.id = exam_id))
    and (catch_up_of is null or rls.owns_event(catch_up_of))
    and (task_id is null or exists (select 1 from public.tasks t where t.id = task_id))
    and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  );

drop policy tasks_insert on public.tasks;
drop policy tasks_update on public.tasks;

create policy tasks_insert on public.tasks for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  );
create policy tasks_update on public.tasks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (goal_id is null or exists (select 1 from public.goals g where g.id = goal_id))
  );
