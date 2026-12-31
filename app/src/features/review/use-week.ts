import { reviewEntries, timeByGoal, weekReview, type GoalRow, type ReviewCompletion, type TaskRow, type TimeByGoal, type WeekReview } from '@alarm-calendar/core';
import { useEffect, useMemo, useState } from 'react';

import { fetchCompletionsBetween } from '@/features/completions/completions-api';
import { useGoalsStore } from '@/features/goals/goals-store';
import { fetchTasksDoneBetween } from '@/features/tasks/tasks-api';
import { useTasksStore } from '@/features/tasks/tasks-store';
import { useNow } from '@/hooks/use-now';
import { addDays, startOfZonedDay, zonedDate } from '@/lib/zoned-time';

import { useReviewData } from './use-review';

/** The habits screen loads 28 days; a week and the one before it have to lie inside that to be read from there. */
const LOADED_DAYS = 28;

export interface Week {
  review: WeekReview;
  time: TimeByGoal;
  goals: readonly GoalRow[];
}

/** A week that is further back than what is loaded; null while it loads, 'error' when it could not. */
type OlderWeek = { start: string; completions: ReviewCompletion[]; tasks: TaskRow[] } | { start: string; error: true } | null;

/** One week's review; null while loading, 'error' when an older week could not be read. */
export function useWeek(weekStart: string): Week | 'error' | null {
  const data = useReviewData();
  const tasks = useTasksStore((state) => state.rows);
  const goals = useGoalsStore((state) => state.rows);
  const now = useNow();
  const [older, setOlder] = useState<OlderWeek>(null);
  const tz = data?.settings.timezone ?? null;
  const isOlder = tz !== null && addDays(weekStart, -7) < addDays(zonedDate(now, tz), -LOADED_DAYS);

  useEffect(() => {
    if (!isOlder || tz === null) return;
    let cancelled = false;
    const from = startOfZonedDay(addDays(weekStart, -7), tz);
    const to = startOfZonedDay(addDays(weekStart, 7), tz);
    void Promise.all([fetchCompletionsBetween(from, to), fetchTasksDoneBetween(from, to)]).then(([completions, done]) => {
      if (cancelled) return;
      setOlder(completions.data === null || done.data === null ? { start: weekStart, error: true } : { start: weekStart, completions: completions.data, tasks: done.data });
    });
    return () => {
      cancelled = true;
    };
  }, [isOlder, weekStart, tz]);

  return useMemo(() => {
    if (data === null) return null;
    let source = data;
    let counted: readonly TaskRow[] = tasks;
    if (isOlder) {
      if (older === null || older.start !== weekStart) return null;
      if ('error' in older) return 'error';
      source = { ...data, completions: older.completions };
      counted = [...tasks.filter((task) => task.done_at === null), ...older.tasks];
    }
    const review = weekReview(source, counted, weekStart, now);
    const entries = reviewEntries(source, weekStart, addDays(weekStart, 6), now);
    // A goal finished before this week has nothing to answer for in it.
    const shown = goals.filter((goal) => goal.done_at === null || Date.parse(goal.done_at) >= startOfZonedDay(weekStart, source.settings.timezone).getTime());
    return { review, goals: shown, time: timeByGoal(shown, source.events, entries, review.tasksDone) };
  }, [data, isOlder, older, weekStart, tasks, goals, now]);
}
