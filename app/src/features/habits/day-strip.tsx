import type { HabitDay, HabitDayState } from '@alarm-calendar/core';

import { cn } from '@/lib/utils';
import { formatDay, weekdayOfDate, weekdayShortName } from '@/lib/zoned-time';

const STATE_TEXT: Record<HabitDayState, string> = {
  none: 'did not ring',
  open: 'still open',
  off: 'left out',
  missed: 'missed',
  partial: 'partly',
  done: 'done',
};

function summary(days: readonly HabitDay[]): string {
  const count = (state: HabitDayState): number => days.filter((day) => day.state === state).length;
  const parts = (['done', 'partial', 'missed', 'off'] as const).flatMap((state) => (count(state) === 0 ? [] : [`${count(state)} ${STATE_TEXT[state]}`]));
  return `Last ${days.length} days: ${parts.length === 0 ? 'nothing rang' : parts.join(', ')}`;
}

/** One day: solid is done, filled part of the way is partly, dashed is missed, a dot is left out, faint did not ring. */
function DayCell({ day, className }: { day: HabitDay; className?: string }) {
  const { state, share } = day;
  return (
    <span
      className={cn(
        'relative flex items-center justify-center overflow-hidden rounded-[4px]',
        state === 'done' && 'bg-foreground/85',
        state === 'partial' && 'bg-foreground/15',
        state === 'missed' && 'border border-dashed border-muted-foreground/80',
        state === 'open' && 'border border-brand',
        (state === 'none' || state === 'off') && 'bg-foreground/6',
        className
      )}
    >
      {state === 'partial' ? <span className="absolute inset-x-0 bottom-0 bg-foreground/60" style={{ height: `${share * 100}%` }} /> : null}
      {state === 'off' ? <span className="size-1 rounded-full bg-foreground/40" /> : null}
    </span>
  );
}

/** The recent days of a habit in one line, today on the right. */
export function DayStrip({ days, className }: { days: readonly HabitDay[]; className?: string }) {
  return (
    <span role="img" aria-label={summary(days)} className={cn('flex gap-[3px]', className)}>
      {days.map((day) => (
        <DayCell key={day.day} day={day} className="h-4 min-w-0 flex-1" />
      ))}
    </span>
  );
}

/** Four weeks as rows of seven, ending today; each day can be read out. */
export function DayGrid({ days }: { days: readonly HabitDay[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden="true" className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted-foreground">
        {days.slice(0, 7).map((day) => (
          <span key={day.day}>{weekdayShortName(weekdayOfDate(day.day)).slice(0, 2)}</span>
        ))}
      </div>
      <ul aria-label={summary(days)} className="grid grid-cols-7 gap-1.5">
        {days.map((day) => (
          <li key={day.day} title={`${formatDay(day.day)}: ${STATE_TEXT[day.state]}`}>
            <span className="sr-only">
              {formatDay(day.day)}: {STATE_TEXT[day.state]}
            </span>
            <DayCell day={day} className="h-7 rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DayKey({ className }: { className?: string }) {
  const sample = (state: HabitDayState, share = 0): HabitDay => ({ day: '2027-01-01', state, share });
  return (
    <p aria-hidden="true" className={cn('flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground', className)}>
      {([sample('done'), sample('partial', 0.5), sample('missed'), sample('off')] as const).map((day) => (
        <span key={day.state} className="flex items-center gap-1.5 first-letter:uppercase">
          <DayCell day={day} className="size-3.5" />
          {STATE_TEXT[day.state]}
        </span>
      ))}
    </p>
  );
}
