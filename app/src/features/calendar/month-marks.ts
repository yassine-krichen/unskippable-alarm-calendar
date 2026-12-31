import type { Occurrence } from './calendar-events';

export interface DayMark {
  title: string;
  color: string | undefined;
}

/**
 * The marks a month's cells show: the alarms that are not everyday routine. An alarm on more than half of the
 * days that have it this often (15 or more in the month) says nothing about one day, so it gets no mark.
 */
export function monthMarks(occurrences: readonly Occurrence[], month: string): Map<string, DayMark[]> {
  const inMonth = occurrences.filter((item) => item.day.startsWith(month) && item.kind === 'normal' && !item.paused);
  const daysByTitle = new Map<string, Set<string>>();
  for (const item of inMonth) {
    const days = daysByTitle.get(item.title) ?? new Set<string>();
    days.add(item.day);
    daysByTitle.set(item.title, days);
  }
  const marks = new Map<string, DayMark[]>();
  for (const item of inMonth) {
    if ((daysByTitle.get(item.title)?.size ?? 0) >= 15) continue;
    const list = marks.get(item.day) ?? [];
    if (!list.some((mark) => mark.title === item.title)) {
      list.push({ title: item.title, color: item.color ?? undefined });
    }
    marks.set(item.day, list);
  }
  return marks;
}
