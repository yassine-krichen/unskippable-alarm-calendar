import { isFreelySkippable } from './alarm-levels';
import { isHabit, statsStartMs } from './habits';
import { missReasonLabel, summarizeMisses } from './misses';
import { eventKindOf } from './occurrences';
import { reviewEntries, type ReviewData } from './review';

import { addDays, formatMinutes, parseTimeToMinutes, zonedDate, zonedParts } from './wall-time';

/**
 * When a habit keeps failing, change the habit. Plain rules on the last three weeks, no guessing: the person always
 * decides, and a suggestion that was answered stays away for three weeks.
 */

export const SUGGESTION_WEEKS = 3;
export const SUGGESTION_SNOOZE_DAYS = 21;
const DAYS_PER_WEEK = 7;
const SHORTEST_BLOCK_MINUTES = 5;

/** The time of day is what is wrong: something else is there, or the person is asleep or out. */
const TIMING_REASONS = new Set(['work', 'exam', 'traffic', 'outside', 'asleep', 'no_time']);

export type Suggestion = { eventId: string; title: string; done: number; missed: number; why: string } & (
  | { kind: 'move'; from: string; to: string }
  | { kind: 'shrink'; fromMinutes: number; toMinutes: number }
  | { kind: 'drop' }
);

/** Later by an hour or two, and earlier instead when that would be late at night. */
function betterTime(time: string, reason: string | null): string {
  const minutes = parseTimeToMinutes(time);
  const step = reason === 'asleep' ? 60 : 120;
  return formatMinutes(minutes + step <= 22 * 60 ? minutes + step : minutes - step);
}

function halfOf(minutes: number): number {
  return Math.max(SHORTEST_BLOCK_MINUTES, Math.round(minutes / 2 / 5) * 5);
}

/**
 * A habit fails a week when at least half of what counted in it was missed. Three such weeks in a row, and:
 * nothing done at all in the three -> drop it; missed mostly because of the time of day -> move it; anything else ->
 * make it smaller. An alarm that must always ring (medicine) is never suggested to shrink or drop.
 */
export function habitSuggestions(data: ReviewData, now: Date): Suggestion[] {
  const tz = data.settings.timezone;
  const today = zonedDate(now, tz);
  const candidates = data.events.filter(
    (event) =>
      isHabit(event) &&
      eventKindOf(event) === 'normal' &&
      !isFreelySkippable(event) &&
      (event.suggestion_snoozed_until == null || event.suggestion_snoozed_until <= today)
  );
  if (candidates.length === 0) return [];
  const from = addDays(today, -SUGGESTION_WEEKS * DAYS_PER_WEEK);
  const entries = reviewEntries({ ...data, events: candidates }, from, addDays(today, -1), now).filter(
    (entry) => entry.at.getTime() >= statsStartMs(data.settings)
  );

  return candidates.flatMap((event): Suggestion[] => {
    const own = entries.filter((entry) => entry.eventId === event.id);
    const weeks = Array.from({ length: SUGGESTION_WEEKS }, (_, index) => {
      const first = addDays(from, index * DAYS_PER_WEEK);
      const last = addDays(first, DAYS_PER_WEEK - 1);
      const inWeek = own.filter((entry) => {
        const day = zonedDate(entry.at, tz);
        return day >= first && day <= last;
      });
      const missed = inWeek.filter((entry) => entry.outcome === 'missed').length;
      return { missed, counted: missed + inWeek.filter((entry) => entry.outcome === 'done' || entry.outcome === 'partial').length };
    });
    if (!weeks.every((week) => week.counted > 0 && week.missed * 2 >= week.counted)) return [];

    const misses = own.filter((entry) => entry.outcome === 'missed');
    const missed = misses.length;
    const done = own.filter((entry) => entry.outcome === 'done' || entry.outcome === 'partial').length;
    const top = summarizeMisses(misses.flatMap((entry) => (entry.reason === null ? [] : [{ event_id: event.id, occurrence_at: entry.recordAt, reason: entry.reason }]))).byReason[0];
    const why = top === undefined ? '' : `mostly "${missReasonLabel(top.id)}"`;
    const base = { eventId: event.id, title: event.title, done, missed, why };
    const time = zonedParts(new Date(event.start_at), tz).time;
    const canMove = event.repeat_unit !== 'hour';
    if (!event.passable) return canMove ? [{ ...base, kind: 'move', from: time, to: betterTime(time, top?.id ?? null) }] : [];
    if (done === 0) return [{ ...base, kind: 'drop' }];
    if (canMove && top !== undefined && TIMING_REASONS.has(top.id)) return [{ ...base, kind: 'move', from: time, to: betterTime(time, top.id) }];
    const smaller = halfOf(event.duration_min);
    if (smaller < event.duration_min) return [{ ...base, kind: 'shrink', fromMinutes: event.duration_min, toMinutes: smaller }];
    return canMove ? [{ ...base, kind: 'move', from: time, to: betterTime(time, top?.id ?? null) }] : [];
  });
}

/** Until when an answered suggestion stays away. */
export function snoozeSuggestionUntil(today: string): string {
  return addDays(today, SUGGESTION_SNOOZE_DAYS);
}

