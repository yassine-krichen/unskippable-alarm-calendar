import { displayScore, habitDays, type HabitEvent, type HabitStats } from '@alarm-calendar/core';

import { Flame } from '@/components/art/flame';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

import { DayKey, DayStrip } from './day-strip';
import { loadHabitCompletions } from './habits-store';
import { TIER_META } from './tier-meta';
import { TierMedal } from './tier-medal';

const STRIP_DAYS = 14;

interface HabitListProps {
  habits: readonly HabitStats[];
  /** Habits whose history is not loaded yet, listed after the scored ones. */
  pending: readonly HabitEvent[];
  loading: boolean;
  today: string;
  tz: string;
  /** The one whose detail is open beside the list. */
  selected: string | null;
  onSelect: (eventId: string) => void;
}

/** Every habit in one compact row: its rank, its last two weeks, its streak and score. A tap opens the rest. */
export function HabitList({ habits, pending, loading, today, tz, selected, onSelect }: HabitListProps) {
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1.5">
        {habits.map((habit) => (
          <li key={habit.eventId}>
            <button
              type="button"
              aria-current={selected === habit.eventId ? 'true' : undefined}
              onClick={() => onSelect(habit.eventId)}
              className={cn(
                'flex w-full items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-left outline-none transition-[background-color,border-color,transform] hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-[0.99]',
                selected === habit.eventId && 'border-foreground/50 bg-muted/60'
              )}
            >
              <TierMedal tier={habit.tier} className="size-9" />
              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="flex items-baseline gap-2">
                  {habit.color === null ? null : <span aria-hidden="true" className="size-2 shrink-0 self-center rounded-full" style={{ backgroundColor: habit.color }} />}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{habit.title}</span>
                  {habit.currentStreak > 1 ? (
                    <span className="flex shrink-0 items-center gap-0.5 self-center text-xs text-muted-foreground tabular-nums">
                      <Flame days={habit.currentStreak} className="size-4" />
                      <span className="sr-only">Streak: </span>
                      {habit.currentStreak}
                    </span>
                  ) : null}
                </span>
                <DayStrip days={habitDays(habit, today, STRIP_DAYS, tz)} />
              </span>
              <span className="w-8 shrink-0 text-right">
                <span className="sr-only">{TIER_META[habit.tier].label}, score </span>
                <span className={cn('text-lg font-semibold tabular-nums', habit.score === null && 'text-muted-foreground')}>
                  {habit.score === null ? '-' : displayScore(habit.score)}
                </span>
              </span>
            </button>
          </li>
        ))}
        {pending.map((event) => (
          <li key={event.id} className="flex items-center gap-3 rounded-xl border px-3 py-2.5">
            <TierMedal tier="unranked" className="size-9" />
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate text-sm font-medium">{event.title}</span>
              {/* Never shown as misses: a habit whose history is not here is loading or unavailable. */}
              {loading ? (
                <Skeleton className="h-4 w-full" aria-label="Loading history" />
              ) : (
                <span className="text-xs text-muted-foreground">Couldn't load its history, so it isn't scored.</span>
              )}
            </span>
            {loading ? null : (
              <Button variant="outline" size="sm" onClick={() => void loadHabitCompletions()}>
                Try again
              </Button>
            )}
          </li>
        ))}
      </ul>
      <DayKey className="px-1" />
    </div>
  );
}
