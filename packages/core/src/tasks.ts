import type { AlarmLevel } from './types';
import { addDays, instantFromZoned, weekdayOfDate, zonedDate, zonedParts } from './wall-time';

/**
 * To-dos and things to buy (table tasks). A task is unscheduled, on a day, or at a time; one with a time has an ordinary
 * alarm the database keeps in step (migration 20261231110000_tasks.sql), so nothing here has to ring anything.
 */

export type TaskList = 'todo' | 'buy';
export const TASK_LISTS: readonly TaskList[] = ['todo', 'buy'];

export interface TaskRow {
  id: string;
  user_id: string;
  list: TaskList;
  title: string;
  notes: string | null;
  /** 'yyyy-MM-dd' in settings.timezone, or null: unscheduled. */
  scheduled_on: string | null;
  /** ISO instant when the task has a time. Never set without scheduled_on. */
  scheduled_at: string | null;
  /** Null follows the default for the title (alarmLevelOf). */
  alarm_level: AlarmLevel | null;
  duration_min: number | null;
  /** ISO instant to finish by. */
  deadline_at: string | null;
  done_at: string | null;
  /** The goal it works towards (goals.ts). */
  goal_id: string | null;
  /** False once deleted. */
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** The columns a client writes. */
export type TaskWriteInput = Partial<
  Pick<TaskRow, 'list' | 'title' | 'notes' | 'scheduled_on' | 'scheduled_at' | 'alarm_level' | 'duration_min' | 'deadline_at' | 'done_at' | 'goal_id' | 'active'>
>;

export const TASK_COLUMNS =
  'id, user_id, list, title, notes, scheduled_on, scheduled_at, alarm_level, duration_min, deadline_at, done_at, goal_id, active, created_at, updated_at';

export const MAX_TASK_TITLE = 120;

/** Both scheduling columns for a wall-clock choice: no day, a day, or a day with a time. */
export function scheduleColumns(day: string | null, time: string | null, tz: string): Pick<TaskRow, 'scheduled_on' | 'scheduled_at'> {
  if (day === null) return { scheduled_on: null, scheduled_at: null };
  return { scheduled_on: day, scheduled_at: time === null ? null : instantFromZoned(day, time, tz).toISOString() };
}

/** Open, and its day or time has passed. A task for today without a time is not late until tomorrow. */
export function isOverdue(task: Pick<TaskRow, 'scheduled_on' | 'scheduled_at' | 'deadline_at' | 'done_at'>, now: Date, tz: string): boolean {
  if (task.done_at !== null) return false;
  if (task.deadline_at !== null && Date.parse(task.deadline_at) < now.getTime()) return true;
  if (task.scheduled_at !== null) return Date.parse(task.scheduled_at) < now.getTime();
  return task.scheduled_on !== null && task.scheduled_on < zonedDate(now, tz);
}

export interface TaskGroups<T> {
  /** Late first, so they are seen and not lost; earliest first. */
  overdue: T[];
  /** Soonest first. */
  scheduled: T[];
  /** Newest first; a deadline comes before none. */
  unscheduled: T[];
  /** Most recently done first. */
  done: T[];
}

export function groupTasks<T extends TaskRow>(tasks: readonly T[], list: TaskList, now: Date, tz: string): TaskGroups<T> {
  const groups: TaskGroups<T> = { overdue: [], scheduled: [], unscheduled: [], done: [] };
  for (const task of tasks) {
    if (task.list !== list || !task.active) continue;
    if (task.done_at !== null) groups.done.push(task);
    else if (isOverdue(task, now, tz)) groups.overdue.push(task);
    else if (task.scheduled_on !== null) groups.scheduled.push(task);
    else groups.unscheduled.push(task);
  }
  // A day without a time sorts after that day's timed tasks.
  const when = (task: T): string => `${task.scheduled_on ?? '9999-12-31'} ${task.scheduled_at === null ? 'z' : new Date(task.scheduled_at).toISOString()}`;
  const bySchedule = (a: T, b: T): number => when(a).localeCompare(when(b)) || a.created_at.localeCompare(b.created_at);
  const deadline = (task: T): number => (task.deadline_at === null ? Number.POSITIVE_INFINITY : Date.parse(task.deadline_at));
  groups.overdue.sort(bySchedule);
  groups.scheduled.sort(bySchedule);
  groups.unscheduled.sort((a, b) => {
    const [first, second] = [deadline(a), deadline(b)];
    return first === second ? Date.parse(b.created_at) - Date.parse(a.created_at) : first - second;
  });
  groups.done.sort((a, b) => Date.parse(b.done_at ?? '') - Date.parse(a.done_at ?? ''));
  return groups;
}

export interface QuickAdd {
  title: string;
  /** 'yyyy-MM-dd', or null when the text names no day. */
  day: string | null;
  /** 'HH:mm', or null. */
  time: string | null;
  durationMin: number | null;
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const FULL_WEEKDAY = '(?:mon|tues|wednes|thurs|fri|satur|sun)day';
const SHORT_WEEKDAY = '(?:mon|tues?|wed|thu(?:rs?)?|fri|sat|sun)';
/** A short name only after "on" or "next", or as the last word: "sun cream" and "sat nav" are things to buy. */
const WEEKDAY = new RegExp(` (?:(?:on |next )?(${FULL_WEEKDAY})(?= )|(?:on |next )(${SHORT_WEEKDAY})(?= )|(${SHORT_WEEKDAY})(?= $))`, 'i');

const pad = (value: number): string => String(value).padStart(2, '0');

function readTime(hours: string, minutes: string | undefined, half: string | undefined): string | null {
  let hour = Number(hours);
  const minute = Number(minutes ?? 0);
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half.toLowerCase().startsWith('p') ? 12 : 0);
  }
  return hour > 23 || minute > 59 ? null : `${pad(hour)}:${pad(minute)}`;
}

/**
 * Reads "Parcel tomorrow 14:30 for 20m" into a title and when. Only clear words count: a day name, today, tonight,
 * tomorrow, "in 3 days", 2027-01-09; a time with a colon or am/pm, or "at 9"; "for 45m" or "for 1h30". Everything else stays the title,
 * and a text that is nothing but a date keeps it as the title rather than losing it.
 */
export function parseQuickAdd(text: string, now: Date, tz: string): QuickAdd {
  const today = zonedParts(now, tz);
  let rest = ` ${text.replace(/\s+/g, ' ').trim()} `;
  // One object, so TypeScript knows the callbacks below change it.
  const found: Omit<QuickAdd, 'title'> = { day: null, time: null, durationMin: null };

  /** Takes the first match out of the text when `read` accepts it. */
  const take = (pattern: RegExp, read: (match: RegExpExecArray) => boolean): void => {
    const match = pattern.exec(rest);
    if (match !== null && read(match)) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
  };

  take(/ for (?:(\d{1,2}) ?h(?:ours?|rs?)? ?)?(?:(\d{1,3}) ?(?:m(?:in(?:ute)?s?)?)?)?(?= )/i, (match) => {
    if (match[1] === undefined && (match[2] === undefined || !/m/i.test(match[0].slice(5)))) return false;
    const minutes = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
    if (minutes < 1 || minutes > 1440) return false;
    found.durationMin = minutes;
    return true;
  });
  const setTime = (match: RegExpExecArray): boolean => {
    found.time = readTime(match[1] ?? '', match[2], match[3]);
    return found.time !== null;
  };
  take(/ (?:at )?(\d{1,2}):(\d{2}) ?([ap]m)?(?= )/i, setTime);
  if (found.time === null) take(/ (?:at )?(\d{1,2})() ?([ap]m)(?= )/i, setTime);
  if (found.time === null) take(/ at (\d{1,2})(?= )/i, setTime);

  take(/ (?:on )?(\d{4}-\d{2}-\d{2})(?= )/, (match) => {
    const named = match[1] as string;
    if (Number.isNaN(Date.parse(`${named}T00:00:00Z`)) || new Date(`${named}T00:00:00Z`).toISOString().slice(0, 10) !== named) return false;
    found.day = named;
    return true;
  });
  if (found.day === null) {
    take(/ (today|tonight|tomorrow)(?= )/i, (match) => {
      found.day = match[1]?.toLowerCase() === 'tomorrow' ? addDays(today.date, 1) : today.date;
      return true;
    });
  }
  if (found.day === null) {
    take(/ in (\d{1,3}) days?(?= )/i, (match) => {
      found.day = addDays(today.date, Number(match[1]));
      return true;
    });
  }
  if (found.day === null) {
    take(WEEKDAY, (match) => {
      const wanted = WEEKDAYS.findIndex((name) => name.startsWith((match[1] ?? match[2] ?? match[3] ?? '').toLowerCase().slice(0, 3)));
      // "Friday" said on a Friday means the next one.
      const ahead = (wanted - weekdayOfDate(today.date) + 7) % 7 || 7;
      found.day = addDays(today.date, ahead);
      return true;
    });
  }
  // A time alone is today, or tomorrow when it has passed.
  if (found.time !== null && found.day === null) found.day = found.time > today.time ? today.date : addDays(today.date, 1);

  const title = rest.replace(/\s+/g, ' ').trim();
  if (title === '') return { title: text.trim(), day: null, time: null, durationMin: null };
  return { title: title.charAt(0).toUpperCase() + title.slice(1), ...found };
}
