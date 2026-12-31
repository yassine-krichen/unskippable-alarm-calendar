import type { CompletionRow, MissRow } from './types';

/**
 * "I didn't do it", with the reason. The same ids and labels are on the Android alarm screen
 * (android/.../alarm/MissReasons.kt); a test keeps the two in step.
 */
export interface MissReason {
  id: string;
  label: string;
  /** Which alarms offer it: all of them, only the prayers, or everything but the prayers. */
  for: 'all' | 'prayer' | 'task';
}

export const MISS_REASONS: readonly MissReason[] = [
  { id: 'janaba', label: 'Janaba', for: 'prayer' },
  { id: 'no_place', label: 'No place to pray', for: 'prayer' },
  { id: 'work', label: 'Work', for: 'all' },
  { id: 'exam', label: 'Exam or class', for: 'all' },
  { id: 'traffic', label: 'Stuck in traffic', for: 'all' },
  { id: 'outside', label: 'Out, not at home', for: 'all' },
  { id: 'asleep', label: 'Was asleep', for: 'all' },
  { id: 'sick', label: 'Sick or in pain', for: 'all' },
  { id: 'tired', label: 'Too tired', for: 'task' },
  { id: 'no_time', label: 'Ran out of time', for: 'task' },
  { id: 'not_motivated', label: "Didn't feel like it", for: 'task' },
  { id: 'forgot', label: 'Forgot', for: 'all' },
  { id: 'other', label: 'Other', for: 'all' },
];

/**
 * Recorded when something that is fine to skip was skipped. Not one of MISS_REASONS: nobody picks it from the list,
 * and it only excuses an occurrence while its alarm is skippable (see habits.ts).
 */
export const SKIPPED_REASON = 'skipped';

export const MISS_NOTE_MAX = 500;

export function missReasonsFor(isPrayer: boolean): MissReason[] {
  return MISS_REASONS.filter((reason) => reason.for === 'all' || reason.for === (isPrayer ? 'prayer' : 'task'));
}

export function missReasonLabel(id: string): string {
  if (id === SKIPPED_REASON) return 'Skipped';
  return MISS_REASONS.find((reason) => reason.id === id)?.label ?? id;
}

const occurrenceKey = (eventId: string, at: string): string => `${eventId}@${Date.parse(at)}`;

/**
 * The completions that still count: a Done that was later marked "didn't do it" does not. A completion made after
 * the miss (a prayer made up as qada) counts again.
 */
export function withoutMissed<T extends Pick<CompletionRow, 'event_id' | 'occurrence_at'> & { done_at?: string }>(
  completions: readonly T[],
  misses: ReadonlyArray<Pick<MissRow, 'event_id' | 'occurrence_at' | 'created_at'>>
): T[] {
  const missedAt = new Map(misses.map((miss) => [occurrenceKey(miss.event_id, miss.occurrence_at), Date.parse(miss.created_at)]));
  return completions.filter((completion) => {
    const at = missedAt.get(occurrenceKey(completion.event_id, completion.occurrence_at));
    return at === undefined || Date.parse(completion.done_at ?? '') > at;
  });
}

export interface MissCount {
  id: string;
  count: number;
}

export interface MissSummary {
  total: number;
  /** Most frequent first. */
  byReason: MissCount[];
  /** Per alarm (event id), most frequent first, each with its most frequent reason. */
  byEvent: Array<MissCount & { topReason: string }>;
}

const ranked = (counts: Map<string, number>): MissCount[] =>
  [...counts].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));

export function summarizeMisses(
  misses: ReadonlyArray<Pick<MissRow, 'event_id' | 'occurrence_at' | 'reason'>>,
  sinceMs: number = 0
): MissSummary {
  const reasons = new Map<string, number>();
  const events = new Map<string, Map<string, number>>();
  let total = 0;
  for (const miss of misses) {
    // A free skip is not something that went wrong, so it does not belong under "why missed".
    if (miss.reason === SKIPPED_REASON || Date.parse(miss.occurrence_at) < sinceMs) continue;
    total += 1;
    reasons.set(miss.reason, (reasons.get(miss.reason) ?? 0) + 1);
    const forEvent = events.get(miss.event_id) ?? new Map<string, number>();
    forEvent.set(miss.reason, (forEvent.get(miss.reason) ?? 0) + 1);
    events.set(miss.event_id, forEvent);
  }
  const byEvent = [...events]
    .map(([id, counts]) => ({
      id,
      count: [...counts.values()].reduce((sum, count) => sum + count, 0),
      topReason: ranked(counts)[0]!.id,
    }))
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return { total, byReason: ranked(reasons), byEvent };
}
