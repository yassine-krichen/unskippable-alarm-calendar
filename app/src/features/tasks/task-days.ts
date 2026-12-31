import type { TaskRow } from '@alarm-calendar/core';

import { addDays } from '@/lib/zoned-time';

/** Open tasks on a day without a time, by day. One with a time is on the calendar through its alarm. */
export function dayTasks(tasks: readonly TaskRow[]): Map<string, TaskRow[]> {
  const byDay = new Map<string, TaskRow[]>();
  for (const task of tasks) {
    if (!task.active || task.done_at !== null || task.scheduled_on === null || task.scheduled_at !== null) continue;
    byDay.set(task.scheduled_on, [...(byDay.get(task.scheduled_on) ?? []), task]);
  }
  return byDay;
}

/** An all-day chip for the calendar grid; `task: true` sends a click to the task sheet. */
export interface TaskCalendarEvent {
  id: string;
  title: string;
  start: string;
  /** Exclusive, as FullCalendar wants all-day ends. */
  end: string;
  allDay: true;
  className: string;
  editable: false;
  extendedProps: { task: true };
}

export function toTaskCalendarEvents(byDay: ReadonlyMap<string, readonly TaskRow[]>): TaskCalendarEvent[] {
  return [...byDay].flatMap(([day, tasks]) =>
    tasks.map((task) => ({
      id: task.id,
      title: task.title,
      start: day,
      end: addDays(day, 1),
      allDay: true as const,
      className: 'task-chip',
      editable: false as const,
      extendedProps: { task: true as const },
    }))
  );
}
