import type { HabitStats } from './habits';
import { dateStringFromDayNumber, dayNumberFromDateString, localDateString } from './time-zone';

/** 'none': it did not ring. 'open': it rang, or will, and is not settled yet. 'off': excused, skipped or paused. */
export type HabitDayState = 'none' | 'open' | 'off' | 'missed' | 'partial' | 'done';

export interface HabitDay {
  day: string;
  state: HabitDayState;
  /** 0 to 1: how much of what counted that day was done. */
  share: number;
}

/** The last `count` days of a habit up to and including `today`, oldest first: the strip that stands for it in a list. */
export function habitDays(habit: Pick<HabitStats, 'occurrences'>, today: string, count: number, timezone: string): HabitDay[] {
  const byDay = new Map<string, HabitStats['occurrences']>();
  for (const occurrence of habit.occurrences) {
    const day = localDateString(occurrence.at, timezone);
    byDay.set(day, [...(byDay.get(day) ?? []), occurrence]);
  }
  const last = dayNumberFromDateString(today);
  return Array.from({ length: count }, (_, index) => {
    const day = dateStringFromDayNumber(last - count + 1 + index);
    const rings = byDay.get(day) ?? [];
    const settled = rings.filter((ring) => ring.outcome === 'done' || ring.outcome === 'missed');
    if (settled.length === 0) {
      const state = rings.length === 0 ? 'none' : rings.some((ring) => ring.outcome === 'pending') ? 'open' : 'off';
      return { day, state, share: 0 };
    }
    const share = settled.reduce((sum, ring) => sum + (ring.outcome === 'done' ? (ring.percent ?? 100) / 100 : 0), 0) / settled.length;
    return { day, state: share === 0 ? 'missed' : share === 1 ? 'done' : 'partial', share };
  });
}
