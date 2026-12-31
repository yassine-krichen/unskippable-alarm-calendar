import { GOAL_COLUMNS, type GoalRow, type GoalWriteInput } from '@alarm-calendar/core';

import { fail, ok, type Result } from '@/lib/result';
import { TABLE_MISSING, isMissingTable } from '@/lib/row-store';
import { supabase } from '@/lib/supabase';

const LIMIT = 200;

export async function fetchGoals(): Promise<Result<GoalRow[]>> {
  const { data, error } = await supabase
    .from('goals')
    .select(GOAL_COLUMNS)
    .eq('active', true)
    .order('deadline', { ascending: true })
    .limit(LIMIT)
    .overrideTypes<GoalRow[], { merge: false }>();
  if (error) return fail(isMissingTable(error) ? TABLE_MISSING : error.message);
  return ok(data ?? []);
}

export async function createGoal(input: GoalWriteInput): Promise<Result<GoalRow>> {
  // user_id defaults to auth.uid() in the database; RLS rejects anything else.
  const { data, error } = await supabase.from('goals').insert(input).select(GOAL_COLUMNS).single<GoalRow>();
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

export async function updateGoal(id: string, input: GoalWriteInput): Promise<Result<GoalRow>> {
  const { data, error } = await supabase.from('goals').update(input).eq('id', id).select(GOAL_COLUMNS).single<GoalRow>();
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}
