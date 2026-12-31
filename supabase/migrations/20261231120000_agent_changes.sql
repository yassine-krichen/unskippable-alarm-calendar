-- The undo journal of the MCP server (v0.4, phase 3).
--
-- The command line keeps its journal in a file; a hosted server has no disk, so each change a chat app makes is one row
-- here: what was asked, and the rows before and after. `undo` reads it back. It holds only what the person's own tables
-- already hold, under the same row level security, and nothing in the installed apps reads it.
--
-- The history of a change cannot be rewritten: only the two undo columns can be updated. The server deletes entries older
-- than 90 days when it adds one.
--
-- Down (manual): drop table public.agent_changes;

create table public.agent_changes (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  command text not null check (length(command) between 1 and 200),
  summary text not null check (length(summary) <= 20000),
  -- [{ table, kind, id, before, after }], in the order they were written.
  ops jsonb not null check (jsonb_typeof(ops) = 'array' and jsonb_array_length(ops) between 1 and 2000),
  -- The change stopped half-way: these are the steps that landed.
  partial boolean not null default false,
  undone_at timestamptz,
  -- Steps an interrupted undo already put back, so a retry skips them.
  reverted_steps integer[] not null default '{}'
);

create index agent_changes_user_id_idx on public.agent_changes (user_id, id desc);

alter table public.agent_changes enable row level security;

revoke all on public.agent_changes from anon;
revoke all on public.agent_changes from authenticated;
grant select, insert, delete on public.agent_changes to authenticated;
grant update (undone_at, reverted_steps) on public.agent_changes to authenticated;

create policy agent_changes_select on public.agent_changes for select to authenticated
  using (user_id = (select auth.uid()));
create policy agent_changes_insert on public.agent_changes for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy agent_changes_update on public.agent_changes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy agent_changes_delete on public.agent_changes for delete to authenticated
  using (user_id = (select auth.uid()));
