import type { HabitStats, HabitTier } from '@alarm-calendar/core';

const ORDER: readonly HabitTier[] = ['unranked', 'bronze', 'silver', 'gold', 'platinum', 'diamond'];
const STORAGE_KEY = 'alarm-calendar.ranks';

/** The rank each habit was last seen with on this device. */
export type SeenRanks = Readonly<Record<string, HabitTier>>;

export interface RankUp {
  eventId: string;
  title: string;
  from: HabitTier;
  to: HabitTier;
}

/**
 * What rose since last time, highest rank first. A habit seen for the first time is only remembered: opening the app on
 * a new device is not news. A first rank counts from silver up, since everything starts somewhere.
 */
export function rankUps(seen: SeenRanks | null, habits: ReadonlyArray<Pick<HabitStats, 'eventId' | 'title' | 'tier'>>): RankUp[] {
  return habits
    .flatMap((habit) => {
      const from = seen?.[habit.eventId];
      if (from === undefined || ORDER.indexOf(habit.tier) <= ORDER.indexOf(from)) return [];
      if (from === 'unranked' && habit.tier === 'bronze') return [];
      return [{ eventId: habit.eventId, title: habit.title, from, to: habit.tier }];
    })
    .sort((a, b) => ORDER.indexOf(b.to) - ORDER.indexOf(a.to));
}

export function readSeenRanks(): SeenRanks | null {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, HabitTier] => ORDER.includes(entry[1] as HabitTier)));
  } catch {
    return null;
  }
}

/** Remembers the ranks shown now; a habit that is not in this report (still loading, say) keeps its own. */
export function writeSeenRanks(seen: SeenRanks | null, habits: ReadonlyArray<Pick<HabitStats, 'eventId' | 'tier'>>): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ ...seen, ...Object.fromEntries(habits.map((habit) => [habit.eventId, habit.tier])) }));
  } catch {
    // Worst case the same news is told twice.
  }
}
