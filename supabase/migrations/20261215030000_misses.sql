-- "I didn't do it", with a reason. A separate table, not a new completion status: an app from before this
-- migration reads every completions row as done, so a miss stored there would count as a success.
--
-- Down (manual): drop table public.misses;

create table public.misses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  occurrence_at timestamptz not null,
  reason text not null check (length(reason) between 1 and 40),
  note text check (note is null or length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (event_id, occurrence_at)
);

create index misses_user_id_idx on public.misses (user_id);

alter table public.misses enable row level security;
revoke all on public.misses from anon;

-- The exists() stops a user attaching a row to someone else's event, as for completions.
create policy misses_select on public.misses for select to authenticated
  using (user_id = (select auth.uid()));
create policy misses_insert on public.misses for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.events e where e.id = event_id)
  );
create policy misses_update on public.misses for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.events e where e.id = event_id)
  );
create policy misses_delete on public.misses for delete to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.misses to authenticated;

alter publication supabase_realtime add table public.misses;
