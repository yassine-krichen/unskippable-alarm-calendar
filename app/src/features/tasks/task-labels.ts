import { alarmLevelOf, isOverdue, type TaskList, type TaskRow } from '@alarm-calendar/core';

import { addDays, formatDay, formatTimeInZone, zonedDate } from '@/lib/zoned-time';

export const LIST_LABELS: Record<TaskList, string> = { todo: 'To do', buy: 'To buy' };

export function dayLabel(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  return formatDay(day);
}

/** "Tomorrow, 14:30 · 20 min · by Fri 9 Jan": when it is, then what else matters. Empty for a bare item. */
export function describeTask(task: TaskRow, now: Date, tz: string): string {
  const today = zonedDate(now, tz);
  const parts: string[] = [];
  if (task.scheduled_on !== null) {
    const time = task.scheduled_at === null ? '' : `, ${formatTimeInZone(new Date(task.scheduled_at), tz)}`;
    parts.push(`${dayLabel(task.scheduled_on, today)}${time}`);
  }
  if (task.duration_min !== null) parts.push(`${task.duration_min} min`);
  if (task.deadline_at !== null) parts.push(`by ${dayLabel(zonedDate(new Date(task.deadline_at), tz), today)}`);
  if (task.scheduled_at !== null && task.done_at === null && alarmLevelOf(task) !== 'normal') {
    parts.push(alarmLevelOf(task) === 'hard' ? 'hard alarm' : 'soft alarm');
  }
  return parts.join(' · ');
}

export function isLate(task: TaskRow, now: Date, tz: string): boolean {
  return isOverdue(task, now, tz);
}
