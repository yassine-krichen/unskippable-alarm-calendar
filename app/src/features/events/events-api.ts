import { EVENT_OPTIONAL_COLUMNS, type EventRow } from '@alarm-calendar/core';

import { optionalColumnsOf, resetMissingColumns } from '@/lib/optional-columns';
import { supabase } from '@/lib/supabase';
import { fail, ok, type Result } from '@/lib/result';

import type { EventWriteInput } from './event-form';

const BASE_COLUMNS =
  'id, user_id, title, notes, start_at, duration_min, repeat_unit, repeat_interval, repeat_weekdays, ends_at, max_snoozes, snooze_minutes, passable, color, active, created_at, updated_at, kind, prayer, exam_id, exam_role, catch_up_of, show_in_calendar';

const eventColumns = optionalColumnsOf('events', BASE_COLUMNS, ['agent_key', ...EVENT_OPTIONAL_COLUMNS]);

/** Test hook: forget the columns that were found missing. */
export function resetEventColumns(): void {
  eventColumns.reset();
  resetMissingColumns();
}

export async function fetchActiveEvents(): Promise<Result<EventRow[]>> {
  const { data, error } = await eventColumns.run((columns) =>
    supabase
      .from('events')
      .select(columns)
      .eq('active', true)
      .order('start_at', { ascending: true })
      .overrideTypes<EventRow[], { merge: false }>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

export async function createEvent(input: EventWriteInput): Promise<Result<EventRow>> {
  // user_id defaults to auth.uid() in the database; RLS rejects anything else.
  const { data, error } = await eventColumns.run((columns, strip) =>
    supabase.from('events').insert(strip(input)).select(columns).single<EventRow>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

/** One statement, so the alarms of a template are created together or not at all. */
export async function createEvents(inputs: EventWriteInput[]): Promise<Result<EventRow[]>> {
  const { data, error } = await eventColumns.run((columns, strip) =>
    supabase.from('events').insert(inputs.map(strip)).select(columns).overrideTypes<EventRow[], { merge: false }>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

/**
 * Inserts catch-up sessions with INSERT ... ON CONFLICT (catch_up_of) DO NOTHING (the unique index on
 * events.catch_up_of): a miss two devices both notice gets one catch-up. Returns only the rows this call
 * inserted, so a conflict is an empty list, not an error.
 */
export async function insertCatchUps(inputs: EventWriteInput[]): Promise<Result<EventRow[]>> {
  const { data, error } = await eventColumns.run((columns, strip) =>
    supabase
      .from('events')
      .upsert(inputs.map(strip), { onConflict: 'catch_up_of', ignoreDuplicates: true })
      .select(columns)
      .overrideTypes<EventRow[], { merge: false }>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

/** Editing a recurring event changes the whole series going forward; past completions stay. */
export async function updateEvent(id: string, input: Partial<EventWriteInput> & { active?: boolean }): Promise<Result<EventRow>> {
  const { data, error } = await eventColumns.run((columns, strip) =>
    supabase.from('events').update(strip(input)).eq('id', id).select(columns).single<EventRow>()
  );
  if (error || data === null) return fail(error?.message ?? 'No data');
  return ok(data);
}

/** The app's own alarm with a fixed key: changed (and switched on again) when it exists, made when it does not. */
export async function saveKeyedEvent(key: string, input: EventWriteInput): Promise<Result<EventRow>> {
  const { data, error } = await eventColumns.run((columns, strip) =>
    supabase
      .from('events')
      .update({ ...strip(input), active: true })
      .eq('agent_key', key)
      .select(columns)
      .maybeSingle<EventRow>()
  );
  if (error) return fail(error.message);
  return data === null ? createEvent({ ...input, agent_key: key }) : ok(data);
}

/** Delete is a soft delete: the row stays so completions keep their event. */
export async function deactivateEvent(id: string): Promise<Result<null>> {
  return deactivateEvents([id]);
}

/** Soft-deletes several alarms in one statement; each id must match a row of the signed-in user. */
export async function deactivateEvents(ids: string[]): Promise<Result<null>> {
  const { data, error } = await supabase
    .from('events')
    .update({ active: false })
    .in('id', ids)
    .select('id')
    .overrideTypes<Array<{ id: string }>, { merge: false }>();
  if (error) return fail(error.message);
  // RLS hides rows that are not yours and a stale id matches nothing; neither is a delete.
  if (data.length === 0) return fail('That alarm no longer exists. Reload and try again.');
  return ok(null);
}
