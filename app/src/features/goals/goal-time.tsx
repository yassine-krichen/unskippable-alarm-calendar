import type { GoalRow, TimeByGoal } from '@alarm-calendar/core';
import { TargetIcon } from 'lucide-react';

import { formatMinutesLong } from '@/lib/format-minutes';
import { cn } from '@/lib/utils';

/** Where a week's time went, longest first, with the goals that got none said plainly. */
export function GoalTimeBars({ time, goals }: { time: TimeByGoal; goals: readonly GoalRow[] }) {
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  const rows = [...time.goals].sort((a, b) => b.minutes - a.minutes);
  const longest = Math.max(1, time.unlinkedMinutes, ...rows.map((row) => row.minutes));
  const nothing = rows.every((row) => row.minutes === 0) && time.unlinkedMinutes === 0;
  if (nothing) return <p className="text-sm text-muted-foreground">Nothing finished yet this week.</p>;
  return (
    <ul className="flex flex-col gap-3" aria-label="Time by goal">
      {rows.map((row) => (
        <TimeBar key={row.goalId} title={titles.get(row.goalId) ?? ''} minutes={row.minutes} longest={longest} />
      ))}
      {time.unlinkedMinutes > 0 ? <TimeBar title="Not linked to a goal" minutes={time.unlinkedMinutes} longest={longest} muted /> : null}
    </ul>
  );
}

function TimeBar({ title, minutes, longest, muted = false }: { title: string; minutes: number; longest: number; muted?: boolean }) {
  return (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-sm">
        <span className={cn('min-w-0 truncate', muted && 'text-muted-foreground')}>{title}</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">{minutes === 0 ? 'no time' : formatMinutesLong(minutes)}</span>
      </span>
      {minutes === 0 ? (
        <span className="flex h-2 items-center rounded-full border border-dashed" aria-hidden="true" />
      ) : (
        <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span
            className={cn('grow-x block h-full rounded-full', muted ? 'bg-muted-foreground/40' : 'bg-primary')}
            style={{ width: `${Math.max(3, (minutes / longest) * 100)}%` }}
          />
        </span>
      )}
    </li>
  );
}

export function NeglectedGoals({ time, goals }: { time: TimeByGoal; goals: readonly GoalRow[] }) {
  const open = new Map(goals.filter((goal) => goal.done_at === null).map((goal) => [goal.id, goal.title]));
  const none = time.goals.filter((row) => row.minutes === 0 && open.has(row.goalId)).map((row) => open.get(row.goalId) ?? '');
  if (none.length === 0) return null;
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <TargetIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        No time yet for {none.length === 1 ? none[0] : `${none.slice(0, -1).join(', ')} and ${none[none.length - 1]}`}.
      </span>
    </p>
  );
}
