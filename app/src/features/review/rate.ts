import { PRAYER_ON_TIME_MINUTES, type CompletionRow, type PrayerTiming, type ReviewEntry } from '@alarm-calendar/core';

import { useAuthStore } from '@/features/auth/auth-store';
import { saveCompletion } from '@/features/completions/completions-api';
import { upsertCompletion } from '@/features/completions/completions-store';
import { upsertExamCompletion } from '@/features/exams/exams-store';
import { upsertHabitCompletion } from '@/features/habits/habits-store';
import { markNotDone, removeMiss, useMissesStore } from '@/features/misses/misses-store';
import { fail, ok, type Result } from '@/lib/result';

export type Rating =
  | { kind: 'done'; percent: number; reason: string | null }
  /** A prayer is not done in part: what matters is when. */
  | { kind: 'prayed'; timing: PrayerTiming }
  | { kind: 'missed'; reason: string; note: string | null };

/**
 * The moment something counts as done when it is said afterwards. A prayer is scored by it, so "on time" and "late" get a
 * moment that says so; made up is now, after its time ended.
 */
export function doneAtOf(entry: Pick<ReviewEntry, 'at'>, rating: Exclude<Rating, { kind: 'missed' }>, now: Date): Date {
  if (rating.kind === 'done' || rating.timing === 'on_time') return entry.at;
  if (rating.timing === 'late') return new Date(Math.min(now.getTime(), entry.at.getTime() + (PRAYER_ON_TIME_MINUTES + 1) * 60_000));
  return now;
}

/** Puts one ring right, whatever was recorded for it before. */
export async function rateEntry(entry: ReviewEntry, rating: Rating, now: Date = new Date()): Promise<Result<null>> {
  if (rating.kind === 'missed') {
    const userId = useAuthStore.getState().session?.user.id;
    if (userId === undefined) return fail('Signed out');
    // Newer than any completion of that ring, so it wins. Kept on this device until it is uploaded.
    await markNotDone({ userId, eventId: entry.eventId, occurrenceAt: entry.recordAt, reason: rating.reason, note: rating.note }, now);
    return ok(null);
  }
  const saved = await saveCompletion({
    eventId: entry.eventId,
    occurrenceAt: entry.recordAt,
    percent: rating.kind === 'done' ? rating.percent : 100,
    reason: rating.kind === 'done' && rating.percent < 100 ? rating.reason : null,
    doneAt: doneAtOf(entry, rating, now).toISOString(),
  });
  if (saved.data === null) return fail(saved.error);
  const row: CompletionRow = saved.data;
  upsertCompletion(row);
  upsertHabitCompletion(row);
  upsertExamCompletion(row);
  // A miss outranks a completion made before it, so it has to go for the correction to count.
  const at = Date.parse(entry.recordAt);
  const miss = useMissesStore.getState().misses.find((candidate) => candidate.event_id === entry.eventId && Date.parse(candidate.occurrence_at) === at);
  return miss === undefined ? ok(null) : removeMiss(miss);
}
