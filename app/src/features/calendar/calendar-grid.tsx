import FullCalendar, { useCalendarController } from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import interactionPlugin from '@fullcalendar/react/interaction';
import classicTheme from '@fullcalendar/react/themes/classic';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import type { ModeRow, StretchDay } from '@alarm-calendar/core';
import { BellOffIcon, CircleIcon, EyeOffIcon, MoonStarIcon, PauseIcon } from 'lucide-react';
import { useEffect, useMemo } from 'react';

import { Badge } from '@/components/ui/badge';
import { CategoryIcon } from '@/features/events/category-icon';
import type { AlarmCategory } from '@/features/events/category-colors';
import { HolidayIcon } from '@/features/holidays/holiday-icon';
import type { HolidayCalendarEvent } from '@/features/holidays/holiday-events';
import { openTask } from '@/features/tasks/open-task-store';
import type { TaskCalendarEvent } from '@/features/tasks/task-days';
import { zonedDate } from '@/lib/zoned-time';

import { slotFromClick, type EventSlot } from './new-event-slot';
import type { CalendarEvent } from './calendar-events';
import { initialScrollTime } from './calendar-range';

import '@fullcalendar/react/skeleton.css';
import '@fullcalendar/react/themes/classic/theme.css';

/** Month is MonthGrid, not FullCalendar. */
type GridView = 'day' | 'three-day' | 'week';

interface CalendarGridProps {
  view: GridView;
  /** The phone layout: today opens scrolled to an hour before now. */
  compact?: boolean;
  /** The day the grid should show, 'yyyy-MM-dd'. */
  anchor: string;
  tz: string;
  /** Monday = 0, as in settings. */
  weekStartsOn: number;
  events: CalendarEvent[];
  cheatDays: ReadonlySet<string>;
  /** The mode that covers most of each day, by 'yyyy-MM-dd'; a day with none is absent. */
  modeDays: ReadonlyMap<string, ModeRow>;
  /** Holidays as all-day chips (display only: a click on one does nothing). */
  holidayEvents: readonly HolidayCalendarEvent[];
  /** The days inside a stretch such as Ramadan, tinted and numbered. */
  stretchDays: ReadonlyMap<string, StretchDay>;
  /** To-dos on a day without a time, as all-day chips. */
  taskEvents: readonly TaskCalendarEvent[];
  onCreate: (slot: EventSlot) => void;
  /** An alarm was tapped; `key` is the occurrence's key. */
  onEdit: (eventId: string, key: string) => void;
}

const INITIAL_VIEW: Record<GridView, string> = {
  day: 'timeGridDay',
  'three-day': 'threeDay',
  week: 'timeGridWeek',
};

// FullCalendar has no built-in three-day grid: a timeGrid view that lasts three days.
const CUSTOM_VIEWS = { threeDay: { type: 'timeGrid', duration: { days: 3 } } } as const;

const TIME_24H = { hour: '2-digit', minute: '2-digit', hour12: false } as const;

/**
 * FullCalendar is the one place the app does not use shadcn markup (it renders its own).
 * It is themed with the shadcn tokens in index.css, its toolbar is hidden (the page renders
 * shadcn Buttons), and it only displays the plain events we hand it.
 */
export function CalendarGrid({
  view,
  compact = false,
  anchor,
  tz,
  weekStartsOn,
  events,
  cheatDays,
  modeDays,
  holidayEvents,
  stretchDays,
  taskEvents,
  onCreate,
  onEdit,
}: CalendarGridProps) {
  const controller = useCalendarController();
  // A cheat day is hatched; a day under a mode is tinted; a day of Ramadan is washed green. Any can share a day.
  const dayClass = (day: string): string =>
    [cheatDays.has(day) ? 'cheat-day' : '', modeDays.has(day) ? 'mode-day' : '', stretchDays.has(day) ? 'stretch-day' : '']
      .filter((name) => name !== '')
      .join(' ');
  // "Ramadan 12" under the date, so a day inside the stretch says where it is without a chip of its own.
  const stretchLabel = (day: string): string | null => {
    const stretch = stretchDays.get(day);
    return stretch === undefined ? null : `${stretch.name} ${stretch.dayNumber}`;
  };
  const allEvents = useMemo(() => [...events, ...holidayEvents, ...taskEvents], [events, holidayEvents, taskEvents]);
  const plugins = useMemo(
    () => [classicTheme, dayGridPlugin, timeGridPlugin, interactionPlugin],
    []
  );

  // The page owns navigation; keep the grid on the anchor it is told to show.
  useEffect(() => {
    controller.gotoDate(anchor);
  }, [controller, anchor]);

  return (
    <FullCalendar
      controller={controller}
      plugins={plugins}
      initialView={INITIAL_VIEW[view]}
      views={CUSTOM_VIEWS}
      initialDate={anchor}
      timeZone={tz}
      // FullCalendar counts Sunday as 0; settings count Monday as 0.
      firstDay={(weekStartsOn + 1) % 7}
      headerToolbar={false}
      tableHeaderSticky
      height="100%"
      // The all-day row holds holidays and to-dos without a time, so it appears when there is one.
      allDaySlot={holidayEvents.length > 0 || taskEvents.length > 0}
      nowIndicator
      scrollTime={initialScrollTime(compact, anchor, new Date(), tz)}
      slotDuration="00:30:00"
      // A number, not true: "auto" makes FullCalendar render an `inert=""` probe that React 19 warns about.
      dayMaxEvents={3}
      eventTimeFormat={TIME_24H}
      slotHeaderFormat={TIME_24H}
      events={allEvents}
      // info.date is the real instant the day starts at in the calendar's zone.
      dayCellClass={(info) => dayClass(zonedDate(info.date, tz))}
      dayLaneClass={(info) => dayClass(zonedDate(info.date, tz))}
      dayHeaderContent={(info) => {
        const day = zonedDate(info.date, tz);
        return (
          <span className="flex flex-col items-center gap-0.5">
            <span>{info.text}</span>
            {stretchLabel(day) !== null ? (
              <span className="text-[0.65rem] font-normal text-muted-foreground">{stretchLabel(day)}</span>
            ) : null}
            {cheatDays.has(day) ? (
              <Badge variant="outline" className="h-4 px-1.5 text-[0.65rem]">
                Cheat day
              </Badge>
            ) : null}
            {modeDays.has(day) ? (
              <Badge variant="secondary" className="h-4 max-w-full px-1.5 text-[0.65rem]">
                <span className="truncate">{modeDays.get(day)?.name}</span>
              </Badge>
            ) : null}
          </span>
        );
      }}
      dayCellTopContent={(info) => {
        const day = zonedDate(info.date, tz);
        return cheatDays.has(day) || modeDays.has(day) || stretchLabel(day) !== null ? (
          <span className="flex min-w-0 items-center gap-1.5">
            {cheatDays.has(day) ? (
              <Badge variant="outline" className="h-4 px-1.5 text-[0.65rem]">
                Cheat day
              </Badge>
            ) : null}
            {modeDays.has(day) ? (
              <Badge variant="secondary" className="h-4 min-w-0 px-1.5 text-[0.65rem]">
                <span className="truncate">{modeDays.get(day)?.name}</span>
              </Badge>
            ) : null}
            {stretchLabel(day) !== null ? (
              <span className="truncate text-[0.65rem] font-normal text-muted-foreground">{stretchLabel(day)}</span>
            ) : null}
            <span>{info.dayNumberText}</span>
          </span>
        ) : (
          true
        );
      }}
      eventContent={(info) => {
        if (info.event.extendedProps['holiday'] === true) {
          const kind = info.event.extendedProps['kind'] === 'religious' ? 'religious' : 'public';
          const publicHoliday = info.event.extendedProps['publicHoliday'] === true;
          return (
            <>
              <HolidayIcon holiday={{ kind, publicHoliday }} className="mt-0.5 size-3" />
              <span className={info.titleClass}>{info.event.title}</span>
            </>
          );
        }
        if (info.event.extendedProps['task'] === true) {
          return (
            <>
              <CircleIcon aria-label="To do" className="mt-0.5 size-3 shrink-0" />
              <span className={info.titleClass}>{info.event.title}</span>
            </>
          );
        }
        const silenced = info.event.extendedProps['silenced'] === true;
        const paused = info.event.extendedProps['paused'] === true;
        const modeName: unknown = info.event.extendedProps['modeName'];
        const prayer = info.event.extendedProps['prayer'] === true;
        const category = info.event.extendedProps['category'] as AlarmCategory | null;
        const hidden = info.event.extendedProps['hidden'] === true;
        return (
          <>
            {prayer ? <MoonStarIcon aria-label="Prayer" className="mt-0.5 size-3 shrink-0" /> : null}
            {category !== null ? <CategoryIcon category={category} inherit className="mt-0.5 size-3" /> : null}
            {hidden ? <EyeOffIcon aria-label="Hidden from the calendar" className="mt-0.5 size-3 shrink-0" /> : null}
            {silenced ? (
              <BellOffIcon aria-label="Silenced by a cheat day" className="mt-0.5 size-3 shrink-0" />
            ) : null}
            {paused ? (
              <PauseIcon
                aria-label={typeof modeName === 'string' ? `Paused by ${modeName}` : 'Paused by a mode'}
                className="mt-0.5 size-3 shrink-0"
              />
            ) : null}
            <span className={info.timeClass}>{info.timeText}</span>
            <span className={paused ? `${info.titleClass} line-through` : info.titleClass}>{info.event.title}</span>
          </>
        );
      }}
      dateClick={(info) => {
        onCreate(slotFromClick({ instant: info.date, allDay: info.allDay }, tz, new Date()));
      }}
      eventClick={(info) => {
        if (info.event.extendedProps['holiday'] === true) return;
        if (info.event.extendedProps['task'] === true) {
          openTask(info.event.id);
          return;
        }
        const eventId: unknown = info.event.extendedProps['eventId'];
        if (typeof eventId === 'string') onEdit(eventId, info.event.id);
      }}
    />
  );
}
