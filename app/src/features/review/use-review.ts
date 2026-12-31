import { needsAnswer, reviewEntries, statsStartOf, type ReviewData, type ReviewEntry } from '@alarm-calendar/core';
import { useMemo } from 'react';

import { useEventsStore } from '@/features/events/events-store';
import { useHabitCompletionsStore } from '@/features/habits/habits-store';
import { useMissesStore } from '@/features/misses/misses-store';
import { useModeConfig } from '@/features/modes/use-modes';
import { usePassesStore } from '@/features/passes/passes-store';
import { useSettingsStore } from '@/features/settings/settings-store';
import { useNow } from '@/hooks/use-now';
import { addDays, zonedDate } from '@/lib/zoned-time';

/** How far back a day can be put right, today included. */
export const REVIEW_DAYS = 7;

/** Everything the reviews and suggestions are made from (the last four weeks), or null until it has loaded. */
export function useReviewData(): ReviewData | null {
  const settings = useSettingsStore((state) => state.settings);
  const events = useEventsStore((state) => state.events);
  const eventsReady = useEventsStore((state) => state.status === 'ready');
  const completions = useHabitCompletionsStore((state) => state.completions);
  const completionsReady = useHabitCompletionsStore((state) => state.status === 'ready');
  const misses = useMissesStore((state) => state.misses);
  const cheatDays = usePassesStore((state) => state.cheatDays);
  const modes = useModeConfig();

  return useMemo(() => {
    // Without the completions everything would look missed.
    if (settings === null || !eventsReady || !completionsReady) return null;
    return { events, completions, misses, cheatDays, modes, settings: { ...settings, stats_start: statsStartOf(settings) } };
  }, [settings, events, eventsReady, completions, completionsReady, misses, cheatDays, modes]);
}

/** What rang from `from` through `to`, oldest first; null until it has loaded. */
export function useReviewEntries(from: string, to: string): ReviewEntry[] | null {
  const data = useReviewData();
  const now = useNow();
  return useMemo(() => (data === null ? null : reviewEntries(data, from, to, now)), [data, from, to, now]);
}

/** The entries of the last week, and which day is today. */
export function useRecentEntries(): { today: string; entries: ReviewEntry[] | null } {
  const tz = useSettingsStore((state) => state.settings?.timezone ?? 'UTC');
  const today = zonedDate(useNow(), tz);
  return { today, entries: useReviewEntries(addDays(today, 1 - REVIEW_DAYS), today) };
}

/** How many rings of the last week nobody has said anything about. */
export function useUnansweredCount(): number {
  const { entries } = useRecentEntries();
  return useMemo(() => (entries ?? []).filter(needsAnswer).length, [entries]);
}
