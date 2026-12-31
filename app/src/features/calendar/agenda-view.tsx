import type { CalendarHoliday, EventRow, ModeRow, StretchDay, TaskRow } from '@alarm-calendar/core';
import { BellOffIcon, CalendarPlusIcon, EyeOffIcon, PauseIcon } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import { EmptyState } from '@/components/art/illustration';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlarmGlyph } from '@/features/events/alarm-glyph';
import { describeRepeat } from '@/features/events/repeat-presets';
import { DayWeather } from '@/features/weather/day-weather';
import type { DayForecast } from '@/features/weather/forecast';
import { NOTE_CLASS } from '@/features/holidays/holiday-events';
import { HolidayIcon } from '@/features/holidays/holiday-icon';
import { TaskRowItem } from '@/features/tasks/task-row';
import { useNow } from '@/hooks/use-now';
import { addDays, formatDay, formatTimeInZone } from '@/lib/zoned-time';

import { groupByDay, type Occurrence } from './calendar-events';

interface AgendaViewProps {
  /** First day listed, 'yyyy-MM-dd'. */
  start: string;
  /** Number of days listed. */
  days: number;
  today: string;
  tz: string;
  events: readonly EventRow[];
  occurrences: readonly Occurrence[];
  /** How many distinct hidden alarms (prayers not counted) ring in this period and are not shown now. */
  hiddenCount: number;
  cheatDays: ReadonlySet<string>;
  /** The mode that covers most of each day, by 'yyyy-MM-dd'. */
  modeDays: ReadonlyMap<string, ModeRow>;
  /** Holidays by day (display only), and the days inside a stretch such as Ramadan. */
  holidayDays: ReadonlyMap<string, readonly CalendarHoliday[]>;
  stretchDays: ReadonlyMap<string, StretchDay>;
  /** Open to-dos on a day without a time. */
  tasksByDay: ReadonlyMap<string, readonly TaskRow[]>;
  /** An alarm was tapped; `key` is the occurrence's key. */
  onEdit: (eventId: string, key: string) => void;
  onCreate: () => void;
  /** The forecast; the days it covers get a weather line in their header. */
  forecast?: readonly DayForecast[];
  /** After the last day, e.g. a button for more of them. */
  footer?: ReactNode;
}

/** A plain list of what rings next, with today first and cheat days called out. */
export function AgendaView({
  start,
  days,
  today,
  tz,
  events,
  occurrences,
  hiddenCount,
  cheatDays,
  modeDays,
  holidayDays,
  stretchDays,
  tasksByDay,
  onEdit,
  onCreate,
  forecast = [],
  footer,
}: AgendaViewProps) {
  const weatherByDay = new Map(forecast.map((item) => [item.day, item]));
  const now = useNow();
  const eventsById = useMemo(() => new Map(events.map((event) => [event.id, event])), [events]);
  const groups = useMemo(() => groupByDay(occurrences), [occurrences]);
  const groupsByDay = useMemo(() => new Map(groups.map((group) => [group.day, group])), [groups]);

  const listedDays: string[] = [];
  for (let offset = 0; offset < days; offset++) {
    const day = addDays(start, offset);
    // Quiet days stay out of the list, except today, cheat days, mode days and holidays, which carry information.
    if (groupsByDay.has(day) || day === today || cheatDays.has(day) || modeDays.has(day) || holidayDays.has(day) || tasksByDay.has(day)) {
      listedDays.push(day);
    }
  }

  if (
    occurrences.length === 0 &&
    !listedDays.some((day) => cheatDays.has(day) || modeDays.has(day) || holidayDays.has(day) || tasksByDay.has(day))
  ) {
    return (
      <div className="flex flex-col items-center px-4 pb-24">
        <EmptyState
          art="calendar"
          title="Nothing rings in this period"
          action={
            <Button onClick={onCreate}>
              <CalendarPlusIcon data-icon="inline-start" />
              New alarm
            </Button>
          }
        >
          Add an alarm and it shows up here, and rings until you answer it.
        </EmptyState>
        <HiddenNote count={hiddenCount} />
        {footer}
      </div>
    );
  }

  return (
    <ol className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-4 pb-24 sm:px-6">
      {listedDays.map((day) => {
        const group = groupsByDay.get(day);
        const cheat = cheatDays.has(day);
        const dayMode = modeDays.get(day);
        const dayHolidays = holidayDays.get(day) ?? [];
        const stretch = stretchDays.get(day);
        return (
          <li key={day} className="flex flex-col gap-1">
            <div className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${cheat ? 'cheat-day' : ''} ${dayMode ? 'mode-day' : ''}`}>
              <h2 className="text-sm font-medium">
                {day === today ? 'Today' : formatDay(day)}
                {day === today ? <span className="font-normal text-muted-foreground">, {formatDay(day)}</span> : null}
              </h2>
              {cheat ? <Badge variant="outline">Cheat day</Badge> : null}
              {dayMode ? <Badge variant="secondary">{dayMode.name}</Badge> : null}
              {stretch ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {stretch.name}, day {stretch.dayNumber} of {stretch.totalDays}
                </span>
              ) : null}
              {weatherByDay.has(day) ? <DayWeather day={weatherByDay.get(day)!} /> : null}
            </div>
            {dayHolidays.length > 0 ? (
              <ul className="flex flex-wrap gap-1.5 px-2" aria-label="Holidays">
                {dayHolidays.map((holiday) => (
                  <li
                    key={holiday.id}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs ${NOTE_CLASS[holiday.kind]}`}
                  >
                    <HolidayIcon holiday={holiday} className="size-3.5" />
                    <span>{holiday.name}</span>
                    {holiday.kind === 'religious' && holiday.publicHoliday ? (
                      <span className="font-medium">Public holiday</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
            {tasksByDay.has(day) ? (
              <ul className="flex flex-col" aria-label="To do">
                {tasksByDay.get(day)?.map((task) => (
                  <TaskRowItem key={task.id} task={task} now={now} tz={tz} />
                ))}
              </ul>
            ) : null}
            {group ? (
              <ul className="flex flex-col">
                {group.occurrences.map((occurrence) => {
                  const event = eventsById.get(occurrence.eventId);
                  return (
                    <li key={occurrence.key}>
                      <Button
                        variant="ghost"
                        className={`h-auto min-h-11 w-full justify-start gap-3 px-2 py-2 text-left font-normal ${occurrence.hidden ? 'opacity-60' : ''}`}
                        onClick={() => onEdit(occurrence.eventId, occurrence.key)}
                      >
                        <span className="w-12 shrink-0 text-sm tabular-nums">
                          {formatTimeInZone(occurrence.start, tz)}
                        </span>
                        <span
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"
                          style={occurrence.color ? { boxShadow: `inset 0 0 0 1.5px ${occurrence.color}` } : undefined}
                        >
                          <AlarmGlyph event={event} title={occurrence.title} className="size-3.5" />
                        </span>
                        <span
                          className={`min-w-0 flex-1 truncate ${occurrence.silenced || occurrence.paused ? 'text-muted-foreground' : ''} ${occurrence.paused ? 'line-through' : ''}`}
                        >
                          {occurrence.title}
                        </span>
                        {event && occurrence.kind === 'normal' && event.repeat_unit !== 'none' ? (
                          <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                            {describeRepeat({ unit: event.repeat_unit, interval: event.repeat_interval })}
                          </span>
                        ) : null}
                        {occurrence.hidden ? (
                          <Badge variant="outline" className="shrink-0">
                            <EyeOffIcon data-icon="inline-start" />
                            Hidden
                          </Badge>
                        ) : null}
                        {occurrence.paused ? (
                          <Badge variant="secondary" className="shrink-0">
                            <PauseIcon data-icon="inline-start" />
                            Paused{occurrence.modeName ? ` by ${occurrence.modeName}` : ''}
                          </Badge>
                        ) : occurrence.shifted && occurrence.modeName ? (
                          <Badge variant="outline" className="shrink-0">
                            Moved by {occurrence.modeName}
                          </Badge>
                        ) : occurrence.silenced ? (
                          <Badge variant="secondary" className="shrink-0">
                            <BellOffIcon data-icon="inline-start" />
                            Silenced
                          </Badge>
                        ) : cheat ? (
                          <Badge variant="outline" className="shrink-0">
                            Rings anyway
                          </Badge>
                        ) : null}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            ) : tasksByDay.has(day) ? null : (
              <p className="px-2 py-2 text-sm text-muted-foreground">{day === today ? 'Nothing more today.' : 'Nothing scheduled.'}</p>
            )}
          </li>
        );
      })}
      {hiddenCount > 0 ? (
        <li>
          <HiddenNote count={hiddenCount} />
        </li>
      ) : null}
      {footer === undefined ? null : <li>{footer}</li>}
    </ol>
  );
}

/** Says so when alarms ring in the period but are hidden from the calendar, so a quiet list is not mistaken for a quiet day. */
function HiddenNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {count === 1 ? '1 hidden alarm rings' : `${count} hidden alarms ring`} in this period. Turn on Show hidden to see{' '}
      {count === 1 ? 'it' : 'them'}.
    </p>
  );
}
