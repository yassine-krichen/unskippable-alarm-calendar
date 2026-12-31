import { NO_MODES, applyModesToInstants, type ModeTimeline } from './modes';
import { alarmLevelOf } from './alarm-levels';
import { eventKindOf, eventOccurrencesBetween, isEventPassable, type OccurrenceSettings } from './occurrences';
import { isOverdue, type TaskRow } from './tasks';
import type { EventRow } from './types';
import { addDays, instantFromZoned, startOfZonedDay, zonedDate } from './wall-time';

/**
 * "Plan my day": puts flexible items (a duration, maybe a deadline) into the free time around prayers and fixed events.
 * Pure and deterministic: the app, the CLI and the MCP server show the same preview, and applying it only writes the
 * times it returned.
 */

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
/** Starts are on a five minute mark: "14:35" is a plan, "14:33" is noise. */
const START_STEP_MINUTES = 5;
/** Time kept free from a prayer's start, for the prayer itself. */
export const PRAYER_BLOCK_MINUTES = 20;
export const DEFAULT_ITEM_MINUTES = 30;

export interface BusySlot {
  title: string;
  /** ISO instants. */
  start: string;
  end: string;
  prayer: boolean;
}

export interface FlexibleItem {
  id: string;
  title: string;
  durationMin: number;
  /** ISO instant it has to be finished by, or null. */
  deadline: string | null;
}

export interface DayWindow {
  /** 'HH:mm' wall clock; nothing is planned outside. */
  from: string;
  to: string;
  /** Minutes kept free after each planned item. */
  breakMin: number;
}

export const DEFAULT_DAY_WINDOW: DayWindow = { from: '08:00', to: '22:00', breakMin: 10 };

export interface PlannedItem {
  id: string;
  title: string;
  start: string;
  end: string;
}

export interface UnplannedItem {
  id: string;
  title: string;
  /** 'deadline': it fits in the day but not before its deadline. 'no_room': no free stretch is long enough. */
  reason: 'deadline' | 'no_room';
}

export interface DayPlan {
  day: string;
  /** In time order. */
  planned: PlannedItem[];
  unplanned: UnplannedItem[];
  busy: BusySlot[];
}

/**
 * What already takes time on a day: prayers (at least PRAYER_BLOCK_MINUTES) and every alarm that will ring and is on
 * the calendar. Soft alarms and those hidden from the calendar are nudges, not appointments, so they take none.
 */
export function busySlotsOf(
  events: readonly EventRow[],
  day: string,
  settings: OccurrenceSettings,
  cheatDays: readonly string[],
  modes: ModeTimeline = NO_MODES,
  /** Alarms of the tasks being planned: they are what moves. */
  movableTaskIds: ReadonlySet<string> = new Set()
): BusySlot[] {
  const from = startOfZonedDay(day, settings.timezone);
  const to = startOfZonedDay(addDays(day, 1), settings.timezone);
  const cheat = new Set(cheatDays);
  const slots: BusySlot[] = [];
  for (const event of events) {
    const kind = eventKindOf(event);
    if (!event.active || kind === 'pre_prayer') continue;
    if (event.task_id != null && movableTaskIds.has(event.task_id)) continue;
    if (kind === 'normal' && (event.show_in_calendar === false || alarmLevelOf(event) === 'soft')) continue;
    let rings: ReturnType<typeof applyModesToInstants>;
    try {
      // A day of slack on both sides: a mode can shift a ring, and yesterday's last block can run past midnight.
      const starts = eventOccurrencesBetween(event, new Date(from.getTime() - MS_PER_DAY), new Date(to.getTime() + MS_PER_DAY), settings);
      rings = applyModesToInstants(event, starts, modes);
    } catch {
      continue;
    }
    for (const ring of rings) {
      if (ring.paused || (isEventPassable(event) && cheat.has(zonedDate(ring.at, settings.timezone)))) continue;
      const minutes = Math.max(ring.durationMin ?? event.duration_min, kind === 'prayer' ? PRAYER_BLOCK_MINUTES : 0);
      const end = new Date(ring.at.getTime() + minutes * MS_PER_MINUTE);
      if (end <= from || ring.at >= to) continue;
      slots.push({ title: event.title, start: ring.at.toISOString(), end: end.toISOString(), prayer: kind === 'prayer' });
    }
  }
  return slots.sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title));
}

interface Gap {
  start: number;
  end: number;
}

function freeGaps(from: number, to: number, busy: readonly BusySlot[]): Gap[] {
  const gaps: Gap[] = [];
  let cursor = from;
  for (const slot of [...busy].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))) {
    const start = Date.parse(slot.start);
    if (start > cursor) gaps.push({ start: cursor, end: Math.min(start, to) });
    cursor = Math.max(cursor, Date.parse(slot.end));
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push({ start: cursor, end: to });
  return gaps.filter((gap) => gap.end > gap.start);
}

function roundUp(ms: number, base: number): number {
  const step = START_STEP_MINUTES * MS_PER_MINUTE;
  return base + Math.ceil((ms - base) / step) * step;
}

/**
 * Places each item in the first free stretch it fits. Items with a deadline go first, the nearest deadline first, then the
 * rest in the order given (the person's own). Nothing starts before `now`.
 */
export function planDay(input: {
  day: string;
  tz: string;
  now: Date;
  window: DayWindow;
  busy: readonly BusySlot[];
  items: readonly FlexibleItem[];
}): DayPlan {
  const { day, tz, now, window, busy, items } = input;
  const dayStart = startOfZonedDay(day, tz).getTime();
  const from = Math.max(instantFromZoned(day, window.from, tz).getTime(), now.getTime());
  const to = instantFromZoned(day, window.to, tz).getTime();
  let gaps = from < to ? freeGaps(from, to, busy) : [];
  const breakMs = Math.max(0, window.breakMin) * MS_PER_MINUTE;

  const deadlineOf = (item: FlexibleItem): number => (item.deadline === null ? Number.POSITIVE_INFINITY : Date.parse(item.deadline));
  const ordered = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const [first, second] = [deadlineOf(a.item), deadlineOf(b.item)];
      return first === second ? a.index - b.index : first - second;
    });

  const planned: PlannedItem[] = [];
  const unplanned: UnplannedItem[] = [];
  for (const { item } of ordered) {
    const length = item.durationMin * MS_PER_MINUTE;
    const deadline = deadlineOf(item);
    // A deadline that passed before the day cannot be met any more; the item is late, not impossible.
    const limit = deadline <= Math.max(from, dayStart) ? Number.POSITIVE_INFINITY : deadline;
    const fits = (gap: Gap): boolean => roundUp(gap.start, dayStart) + length <= gap.end;
    const gap = gaps.find((candidate) => fits(candidate) && roundUp(candidate.start, dayStart) + length <= limit);
    if (gap === undefined) {
      unplanned.push({ id: item.id, title: item.title, reason: gaps.some(fits) ? 'deadline' : 'no_room' });
      continue;
    }
    const start = roundUp(gap.start, dayStart);
    const end = start + length;
    planned.push({ id: item.id, title: item.title, start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    gaps = gaps.flatMap((candidate) => {
      if (candidate !== gap) return [candidate];
      const rest = { start: end + breakMs, end: gap.end };
      return rest.end > rest.start ? [rest] : [];
    });
  }
  planned.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return { day, planned, unplanned, busy: [...busy] };
}

export function flexibleItemOf(task: Pick<TaskRow, 'id' | 'title' | 'duration_min' | 'deadline_at'>): FlexibleItem {
  return { id: task.id, title: task.title, durationMin: task.duration_min ?? DEFAULT_ITEM_MINUTES, deadline: task.deadline_at };
}

/** The to-dos a plan can place on `day`: every open one, except those that already have a time on another day to come. */
export function plannableTasks<T extends TaskRow>(tasks: readonly T[], day: string, now: Date): T[] {
  return tasks.filter(
    (task) =>
      task.active &&
      task.done_at === null &&
      task.list === 'todo' &&
      (task.scheduled_at === null || task.scheduled_on === day || Date.parse(task.scheduled_at) < now.getTime())
  );
}

/**
 * What a plan starts with: to-dos meant for that day without a time, late ones, and ones due by then. One that already
 * has a time that day stays fixed unless the person picks it.
 */
export function suggestedForDay(tasks: readonly TaskRow[], day: string, now: Date, tz: string): Set<string> {
  const chosen = plannableTasks(tasks, day, now).filter((task) => {
    if (isOverdue(task, now, tz)) return true;
    if (task.scheduled_at !== null) return false;
    return task.scheduled_on === day || (task.deadline_at !== null && zonedDate(new Date(task.deadline_at), tz) <= day);
  });
  return new Set(chosen.map((task) => task.id));
}
