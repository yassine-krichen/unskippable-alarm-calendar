import type { MissRow } from '@alarm-calendar/core';
import { create } from 'zustand';

import { fail, ok, type Result } from '@/lib/result';
import { supabase } from '@/lib/supabase';

/**
 * The "didn't do it" records. They are saved on this device first and uploaded when the server takes them, so
 * marking one works offline, and also before the `misses` table migration has been applied.
 */
const COLUMNS = 'id, user_id, event_id, occurrence_at, reason, note, created_at';
const OUTBOX_KEY = 'alarm-calendar.misses-outbox';
const CACHE_KEY = 'alarm-calendar.misses-cache';
const LOAD_LIMIT = 1000;

interface MissesState {
  /** Server rows plus the ones waiting to be uploaded. */
  misses: MissRow[];
  /** How many are still only on this device. */
  waiting: number;
}

const keyOf = (row: Pick<MissRow, 'event_id' | 'occurrence_at'>): string => `${row.event_id}@${Date.parse(row.occurrence_at)}`;

function readList(key: string): MissRow[] {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? '[]');
    return Array.isArray(value) ? (value as MissRow[]) : [];
  } catch {
    return [];
  }
}

function writeList(key: string, rows: readonly MissRow[]): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(rows));
  } catch {
    // A full or blocked storage must not stop the record from being kept in memory.
  }
}

/** Rows of `over` replace rows of `base` for the same occurrence. */
function merged(base: readonly MissRow[], over: readonly MissRow[]): MissRow[] {
  const byKey = new Map(base.map((row) => [keyOf(row), row]));
  for (const row of over) byKey.set(keyOf(row), row);
  return [...byKey.values()].sort((a, b) => Date.parse(b.occurrence_at) - Date.parse(a.occurrence_at));
}

export const useMissesStore = create<MissesState>(() => ({
  misses: merged(readList(CACHE_KEY), readList(OUTBOX_KEY)),
  waiting: readList(OUTBOX_KEY).length,
}));

function publish(server: readonly MissRow[]): void {
  const outbox = readList(OUTBOX_KEY);
  writeList(CACHE_KEY, server);
  useMissesStore.setState({ misses: merged(server, outbox), waiting: outbox.length });
}

export function resetMisses(): void {
  writeList(CACHE_KEY, []);
  writeList(OUTBOX_KEY, []);
  useMissesStore.setState({ misses: [], waiting: 0 });
}

/** Uploads what is waiting. A failure keeps it for the next try. */
export async function flushMisses(): Promise<void> {
  const outbox = readList(OUTBOX_KEY);
  if (outbox.length === 0) return;
  const { error } = await supabase.from('misses').upsert(outbox, { onConflict: 'event_id,occurrence_at' });
  if (error !== null) {
    console.warn("Could not upload the didn't-do-it records yet:", error.message);
    return;
  }
  const sent = new Set(outbox.map((row) => row.id));
  writeList(OUTBOX_KEY, readList(OUTBOX_KEY).filter((row) => !sent.has(row.id)));
  publish(merged(readList(CACHE_KEY), outbox));
}

export async function loadMisses(): Promise<Result<MissRow[]>> {
  await flushMisses();
  const { data, error } = await supabase
    .from('misses')
    .select(COLUMNS)
    .order('occurrence_at', { ascending: false })
    .limit(LOAD_LIMIT)
    .overrideTypes<MissRow[], { merge: false }>();
  if (error) return fail(error.message);
  publish(data ?? []);
  return ok(data ?? []);
}

/** Keeps a record on this device and tries to upload it. */
export function recordMiss(row: MissRow): Promise<void> {
  writeList(OUTBOX_KEY, merged(readList(OUTBOX_KEY), [row]));
  publish(readList(CACHE_KEY));
  return flushMisses();
}

export interface NewMiss {
  userId: string;
  eventId: string;
  occurrenceAt: string;
  reason: string;
  note: string | null;
}

export function markNotDone(miss: NewMiss, now: Date = new Date()): Promise<void> {
  return recordMiss({
    id: crypto.randomUUID(),
    user_id: miss.userId,
    event_id: miss.eventId,
    occurrence_at: miss.occurrenceAt,
    reason: miss.reason,
    note: miss.note,
    created_at: now.toISOString(),
  });
}

/** Undo. Removes the record here at once, then on the server. */
export async function removeMiss(row: MissRow): Promise<Result<null>> {
  const others = (list: MissRow[]): MissRow[] => list.filter((item) => keyOf(item) !== keyOf(row));
  const waitingOnly = readList(OUTBOX_KEY).some((item) => keyOf(item) === keyOf(row));
  const { error } = await supabase.from('misses').delete().eq('event_id', row.event_id).eq('occurrence_at', row.occurrence_at);
  // A record the server never received needs no server delete to be gone.
  if (error !== null && !waitingOnly) return fail(error.message);
  writeList(OUTBOX_KEY, others(readList(OUTBOX_KEY)));
  publish(others(readList(CACHE_KEY)));
  return ok(null);
}
