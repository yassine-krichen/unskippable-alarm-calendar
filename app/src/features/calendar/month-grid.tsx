import type { ModeRow, StretchDay } from '@alarm-calendar/core';
import { useMemo } from 'react';

import { SkyArt } from '@/features/weather/sky-art';
import type { Sky } from '@/features/weather/forecast';
import { hapticSelection } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { addDays, formatDay } from '@/lib/zoned-time';

import type { Occurrence } from './calendar-events';
import { startOfWeek } from './calendar-range';
import { monthMarks } from './month-marks';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

interface MonthGridProps {
  /** Any day of the month shown, 'yyyy-MM-dd'. */
  anchor: string;
  /** Monday = 0, as in settings. */
  weekStartsOn: number;
  today: string;
  selected: string;
  occurrences: readonly Occurrence[];
  cheatDays: ReadonlySet<string>;
  modeDays: ReadonlyMap<string, ModeRow>;
  stretchDays: ReadonlyMap<string, StretchDay>;
  holidayDays: ReadonlyMap<string, ReadonlyArray<unknown>>;
  /** Days with a to-do that has no time. */
  tasksByDay: ReadonlyMap<string, ReadonlyArray<unknown>>;
  /** The sky per day, for the days the forecast covers. */
  skies: ReadonlyMap<string, Sky>;
  onSelect: (day: string) => void;
}

/**
 * A month that can be read on a phone: a day shows its number, the sky, and a few marks. Only what is unusual
 * that month gets a mark (the everyday routine would fill every cell the same); the day's full list is shown
 * under the grid when it is tapped.
 */
export function MonthGrid({
  anchor,
  weekStartsOn,
  today,
  selected,
  occurrences,
  cheatDays,
  modeDays,
  stretchDays,
  holidayDays,
  tasksByDay,
  skies,
  onSelect,
}: MonthGridProps) {
  const month = anchor.slice(0, 7);
  const days = useMemo(() => {
    const first = startOfWeek(`${month}-01`, weekStartsOn);
    const all = Array.from({ length: 42 }, (_, index) => addDays(first, index));
    // Five weeks when the sixth is entirely the next month.
    return all[35]!.startsWith(month) ? all : all.slice(0, 35);
  }, [month, weekStartsOn]);
  const marks = useMemo(() => monthMarks(occurrences, month), [occurrences, month]);

  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-7 text-center text-xs text-muted-foreground" aria-hidden="true">
        {WEEKDAYS.map((_, index) => (
          <span key={index}>{WEEKDAYS[(weekStartsOn + index) % 7]}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const inMonth = day.startsWith(month);
          const dayMarks = marks.get(day) ?? [];
          const sky = skies.get(day);
          return (
            <button
              key={day}
              type="button"
              aria-pressed={day === selected}
              aria-label={[
                formatDay(day),
                ...dayMarks.map((mark) => mark.title),
                tasksByDay.has(day) ? 'to-dos' : '',
                cheatDays.has(day) ? 'cheat day' : '',
                modeDays.get(day)?.name ?? '',
              ]
                .filter((part) => part !== '')
                .join(', ')}
              onClick={() => {
                hapticSelection();
                onSelect(day);
              }}
              className={cn(
                'relative flex min-h-13 flex-col items-center gap-1 rounded-lg border border-transparent py-1 text-sm tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
                holidayDays.has(day) && 'bg-(--hol-public-soft)',
                stretchDays.has(day) && 'stretch-day',
                modeDays.has(day) && 'mode-day',
                cheatDays.has(day) && 'cheat-day',
                day === selected && 'border-foreground',
                !inMonth && 'opacity-35'
              )}
            >
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-full',
                  day === today && 'bg-primary font-semibold text-primary-foreground'
                )}
              >
                {Number(day.slice(8))}
              </span>
              <span className="flex h-2 items-center gap-0.5" aria-hidden="true">
                {dayMarks.slice(0, 3).map((mark, index) => (
                  <span key={index} className="size-1.5 rounded-full bg-primary" style={{ backgroundColor: mark.color }} />
                ))}
                {tasksByDay.has(day) ? <span className="size-1.5 rounded-full border border-foreground" /> : null}
                {dayMarks.length > 3 ? <span className="text-[0.6rem] leading-none">+</span> : null}
              </span>
              {sky !== undefined ? <SkyArt sky={sky} className="size-4" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
