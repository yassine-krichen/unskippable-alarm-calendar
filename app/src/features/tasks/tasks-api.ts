import { TASK_COLUMNS, type TaskRow, type TaskWriteInput } from '@alarm-calendar/core';

import { fail, ok, type Result } from '@/lib/result';
import { TABLE_MISSING, isMissingTable } from '@/lib/row-store';
import { supabase } from '@/lib/supabase';

/** Done tasks older than this stay in the database but are not loaded. */
const DONE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const LIMIT = 1000;

/** Every open task and what was done in the last month. */
export async function fetchTasks(now: Date = new Date()): Promise<Result<TaskRow[]>> {
  const since = new Date(now.getTime() - DONE_WINDOW_MS).toISOString();
  const { data, error } = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .eq('active', true)
    .or(`done_at.is.null,done_at.gte.${since}`)
    .order('created_at', { ascending: false })
    .limit(LIMIT)
    .overrideTypes<TaskRow[], { merge: false }>();
  if (error) return fail(isMissingTable(error) ? TABLE_MISSING : error.message);
  return ok(data ?? []);
}

/** What was ticked off in a stretch of days, for looking further back than the lists go. */
export async function fetchTasksDoneBetween(from: Date, to: Date): Promise<Result<TaskRow[]>> {
  const { data, error } = await supabase
    .from('tasks')
    .select(TASK_COLUMNS)
    .eq('active', true)
    .gte('done_at', from.toISOString())
    .lt('done_at', to.toISOString())
    .limit(LIMIT)
    .overrideTypes<TaskRow[], { merge: false }>();
  if (error) return isMissingTable(error) ? ok([]) : fail(error.message);
  return ok(data ?? []);
}

export async function createTask(input: TaskWriteInput): Promise<Result<TaskRow>> {
  // user_id defaults to auth.uid() in the database; RLS rejects anything else.
  const { data, error } = await supabase.from('tasks').insert(input).select(TASK_COLUMNS).single<TaskRow>();
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

export async function updateTask(id: string, input: TaskWriteInput): Promise<Result<TaskRow>> {
  const { data, error } = await supabase.from('tasks').update(input).eq('id', id).select(TASK_COLUMNS).single<TaskRow>();
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}
