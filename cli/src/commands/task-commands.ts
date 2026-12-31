import {
  MAX_TASK_TITLE,
  groupTasks,
  instantFromZoned,
  isOverdue,
  isRealDate,
  parseQuickAdd,
  scheduleColumns,
  zonedParts,
  type AlarmLevel,
  type TaskList,
  type TaskRow,
  type TaskWriteInput,
} from '@alarm-calendar/core';
import { z } from 'zod';

import { booleanOption, stringOption, type OptionSpec, type ParsedArgs } from '../args';
import { CliError } from '../errors';
import { dateString, parseDuration } from '../events/event-spec';
import { plural, renderTable } from '../output/render';
import { shortLocal, viewInstant, type InstantView } from '../output/time-format';
import type { Runtime } from '../runtime';

import { defineCommand, type CommandOutput } from './command';
import { findByRef, journalJson, journalled, openWorld, undoHint } from './support';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** A deadline with no time is the end of its day, as in the app. */
const END_OF_DAY = '23:59';
export const MAX_TASKS_AT_ONCE = 100;

/** One to-do in friendly terms. A field left out stays as it is (or empty, on a new one); null clears it. */
export const taskSpecSchema = z.strictObject({
  list: z.enum(['todo', 'buy']).optional().describe('"todo" (default) or "buy" for the shopping list.'),
  title: z.string().trim().min(1).max(MAX_TASK_TITLE).optional().describe('What to do or buy, 1 to 120 characters.'),
  notes: z.string().max(2000).nullable().optional().describe('Free text; null clears it.'),
  day: dateString.nullable().optional().describe('The day it is for (yyyy-MM-dd); null takes it off the calendar.'),
  time: z
    .string()
    .regex(TIME, 'must be a 24-hour time like "14:30"')
    .nullable()
    .optional()
    .describe('Give a time (HH:mm, needs a day) and it rings then, like an alarm; null makes it silent again.'),
  duration: z.union([z.number().int().min(1).max(1440), z.string().regex(/^(\d+h)?(\d+m)?$/)]).nullable().optional().describe('How long it takes: minutes, or text like "1h30m". Day planning uses it.'),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}([ T]([01]\d|2[0-3]):[0-5]\d)?$/, 'must be "2027-01-09" or "2027-01-09 17:00"')
    .refine((value) => isRealDate(value.slice(0, 10)), 'is not a real calendar date')
    .nullable()
    .optional()
    .describe('Finish by: a day, or a day with a time. Null removes it.'),
  level: z.enum(['hard', 'normal', 'soft']).nullable().optional().describe('How its alarm insists when it has a time; null uses the default for its title.'),
});
export type TaskSpec = z.infer<typeof taskSpecSchema>;

/** The columns a spec changes, as the app's own form would write them. */
export function taskColumns(spec: TaskSpec, existing: TaskRow | null, tz: string): TaskWriteInput {
  const patch: TaskWriteInput = {};
  if (spec.list !== undefined) patch.list = spec.list;
  if (spec.title !== undefined) patch.title = spec.title;
  if (spec.notes !== undefined) patch.notes = spec.notes === null || spec.notes.trim() === '' ? null : spec.notes.trim();
  if (spec.duration !== undefined) patch.duration_min = spec.duration === null ? null : (parseDuration(spec.duration) ?? null);
  if (spec.level !== undefined) patch.alarm_level = spec.level;
  if (spec.deadline !== undefined) {
    patch.deadline_at = spec.deadline === null ? null : instantFromZoned(spec.deadline.slice(0, 10), spec.deadline.slice(11) || END_OF_DAY, tz).toISOString();
  }
  if (spec.day !== undefined || spec.time !== undefined) {
    const day = spec.day === undefined ? (existing?.scheduled_on ?? null) : spec.day;
    const keptTime = existing === null || existing.scheduled_at === null ? null : zonedParts(new Date(existing.scheduled_at), tz).time;
    // Taking the day away takes the time with it.
    const time = day === null && spec.time === undefined ? null : spec.time === undefined ? keptTime : spec.time;
    if (time !== null && day === null) throw new CliError('invalid_input', 'A time needs a day too.');
    Object.assign(patch, scheduleColumns(day, time, tz));
  }
  return patch;
}

export interface TaskView {
  id: string;
  list: TaskList;
  title: string;
  notes: string | null;
  day: string | null;
  at: InstantView | null;
  duration_min: number | null;
  deadline: InstantView | null;
  level: AlarmLevel | null;
  late: boolean;
  done_at: InstantView | null;
}

export function taskView(task: TaskRow, tz: string, now: Date): TaskView {
  return {
    id: task.id,
    list: task.list,
    title: task.title,
    notes: task.notes,
    day: task.scheduled_on,
    at: task.scheduled_at === null ? null : viewInstant(task.scheduled_at, tz),
    duration_min: task.duration_min,
    deadline: task.deadline_at === null ? null : viewInstant(task.deadline_at, tz),
    level: task.alarm_level,
    late: isOverdue(task, now, tz),
    done_at: task.done_at === null ? null : viewInstant(task.done_at, tz),
  };
}

export function whenText(task: TaskRow, tz: string): string {
  if (task.scheduled_at !== null) return shortLocal(task.scheduled_at, tz);
  return task.scheduled_on ?? 'no day';
}

const LIST_NAMES: Record<TaskList, string> = { todo: 'to do', buy: 'to buy' };

function listOption(args: ParsedArgs): TaskList | undefined {
  const list = stringOption(args, 'list');
  if (list === undefined || list === 'todo' || list === 'buy') return list;
  throw new CliError('usage', '--list is todo or buy.');
}

export const tasksList = defineCommand({
  path: ['tasks', 'list'],
  summary: 'The to-do and shopping lists: late first, then by day, then without a day.',
  options: [
    { name: 'list', type: 'string', value: 'todo|buy', description: 'Only one of the lists.' },
    { name: 'done', type: 'boolean', description: 'Include what was done (newest 50).' },
  ],
  writes: false,
  needsLogin: true,
  examples: ['alarm-cal tasks list --json', 'alarm-cal tasks list --list buy'],
  async run({ rt, args }) {
    const { store, tz, now } = await openWorld(rt);
    const only = listOption(args);
    const tasks = await store.listTasks();
    const shown = (only === undefined ? (['todo', 'buy'] as const) : [only]).flatMap((list) => {
      const groups = groupTasks(tasks, list, now, tz);
      return [...groups.overdue, ...groups.scheduled, ...groups.unscheduled, ...(booleanOption(args, 'done') === true ? groups.done.slice(0, 50) : [])];
    });
    const rows = shown.map((task) => [
      task.id.slice(0, 8),
      LIST_NAMES[task.list],
      task.title,
      whenText(task, tz),
      task.deadline_at === null ? '' : shortLocal(task.deadline_at, tz),
      task.done_at !== null ? 'done' : isOverdue(task, now, tz) ? 'late' : '',
    ]);
    return {
      data: { timezone: tz, count: shown.length, tasks: shown.map((task) => taskView(task, tz, now)) },
      text: shown.length === 0 ? 'Nothing on the list.' : `${plural(shown.length, 'task')}, times in ${tz}\n${renderTable(['id', 'list', 'title', 'when', 'finish by', 'state'], rows)}`,
    };
  },
});

export async function addTasks(rt: Runtime, specs: readonly TaskSpec[]): Promise<CommandOutput> {
  if (specs.length === 0 || specs.length > MAX_TASKS_AT_ONCE) throw new CliError('invalid_input', `Add 1 to ${MAX_TASKS_AT_ONCE} tasks at a time.`);
  const { store, tz, now } = await openWorld(rt);
  const inputs = specs.map((spec) => {
    if (spec.title === undefined) throw new CliError('invalid_input', 'A task needs a title.');
    return { list: 'todo' as const, ...taskColumns(spec, null, tz) };
  });
  const result = await journalled(rt, store, async (recorder) => {
    const rows = await recorder.createTasks(inputs);
    return { value: rows, changes: rows.map((row) => `added "${row.title}" ${LIST_NAMES[row.list]} (${whenText(row, tz)})`) };
  });
  const past = result.value.filter((task) => task.scheduled_at !== null && Date.parse(task.scheduled_at) <= now.getTime());
  const warnings = past.map((task) => `"${task.title}" is at a time that has passed, so it will not ring.`);
  return {
    data: { timezone: tz, tasks: result.value.map((task) => taskView(task, tz, now)), changes: result.changes, warnings, ...journalJson(result.entry) },
    text: `${result.changes.join('\n')}${warnings.map((warning) => `\nwarning: ${warning}`).join('')}${undoHint(result.entry)}`,
  };
}

const TASK_FLAGS: readonly OptionSpec[] = [
  { name: 'list', type: 'string', value: 'todo|buy', description: 'Which list. Default todo.' },
  { name: 'notes', type: 'string', description: 'Notes; an empty string clears them.' },
  { name: 'day', type: 'string', value: 'yyyy-MM-dd|none', description: 'The day it is for.' },
  { name: 'time', type: 'string', value: 'HH:mm|none', description: 'With a time it rings, like an alarm.' },
  { name: 'duration', type: 'string', value: 'minutes|1h30m|none', description: 'How long it takes; day planning uses it.' },
  { name: 'deadline', type: 'string', value: '"yyyy-MM-dd[ HH:mm]"|none', description: 'Finish by.' },
  { name: 'level', type: 'string', value: 'hard|normal|soft|none', description: 'How its alarm insists.' },
];

function specOfFlags(args: ParsedArgs, title: string | undefined): TaskSpec {
  const spec: Record<string, unknown> = title === undefined ? {} : { title };
  for (const name of ['list', 'notes', 'day', 'time', 'duration', 'deadline', 'level']) {
    const value = stringOption(args, name);
    if (value !== undefined) spec[name] = value === 'none' ? null : name === 'duration' && /^\d+$/.test(value) ? Number(value) : value;
  }
  const parsed = taskSpecSchema.safeParse(spec);
  if (!parsed.success) throw new CliError('invalid_input', parsed.error.issues.map((issue) => `${issue.path.join('.') || 'task'}: ${issue.message}`).join('; '));
  return parsed.data;
}

export const tasksAdd = defineCommand({
  path: ['tasks', 'add'],
  summary: 'Add a to-do or something to buy. Understands "Parcel tomorrow 14:30 for 20m"; flags win over the text.',
  positionals: [{ name: 'text', description: 'What it is, with an optional day, time and length.', required: true, variadic: true }],
  options: [...TASK_FLAGS, { name: 'exact', type: 'boolean', description: 'Use the text as the title, reading no date from it.' }],
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal tasks add "Parcel tomorrow 14:30"', 'alarm-cal tasks add --list buy "Oat milk"', 'alarm-cal tasks add "Tax form" --deadline 2027-01-31 --duration 1h'],
  async run({ rt, args }) {
    const text = args.positionals.join(' ');
    const flags = specOfFlags(args, undefined);
    if (booleanOption(args, 'exact') === true) return addTasks(rt, [{ ...flags, title: checkedTitle(text) }]);
    const { tz, now } = await openWorld(rt);
    const read = parseQuickAdd(text, now, tz);
    return addTasks(rt, [
      { day: read.day, time: read.time, duration: read.durationMin, ...flags, title: checkedTitle(read.title) },
    ]);
  },
});

function checkedTitle(title: string): string {
  const parsed = taskSpecSchema.shape.title.unwrap().safeParse(title);
  if (!parsed.success) throw new CliError('invalid_input', `The title must be 1 to ${MAX_TASK_TITLE} characters.`);
  return parsed.data;
}

export interface TaskChange {
  ref: string;
  spec: TaskSpec;
}

function findTask(tasks: readonly TaskRow[], ref: string): TaskRow {
  return findByRef(tasks.filter((task) => task.active), ref, 'task');
}

function sameValue(before: unknown, after: unknown): boolean {
  if (typeof before === 'string' && typeof after === 'string' && /T\d{2}:/.test(before) && /T\d{2}:/.test(after)) return Date.parse(before) === Date.parse(after);
  return before === after;
}

export async function updateTasks(rt: Runtime, changes: readonly TaskChange[]): Promise<CommandOutput> {
  if (changes.length === 0 || changes.length > MAX_TASKS_AT_ONCE) throw new CliError('invalid_input', `Change 1 to ${MAX_TASKS_AT_ONCE} tasks at a time.`);
  const { store, tz, now } = await openWorld(rt);
  const tasks = await store.listTasks();
  const work = changes.map(({ ref, spec }) => {
    const task = findTask(tasks, ref);
    const columns = taskColumns(spec, task, tz);
    const patch = Object.fromEntries(Object.entries(columns).filter(([column, value]) => !sameValue(task[column as keyof TaskRow], value))) as TaskWriteInput;
    return { task, patch };
  });
  if (new Set(work.map(({ task }) => task.id)).size < work.length) throw new CliError('invalid_input', 'The same task is there twice.');
  const result = await journalled(rt, store, async (recorder) => {
    const lines: string[] = [];
    for (const { task, patch } of work) {
      if (Object.keys(patch).length === 0) continue;
      const after = await recorder.updateTask(task, patch);
      const moved = 'scheduled_on' in patch || 'scheduled_at' in patch ? `: ${whenText(task, tz)} -> ${whenText(after, tz)}` : '';
      lines.push(`changed "${task.title}"${after.title === task.title ? '' : ` to "${after.title}"`}${moved}`);
    }
    return { value: null, changes: lines };
  });
  const after = new Map((await store.listTasks()).map((task) => [task.id, task]));
  return {
    data: { timezone: tz, tasks: work.map(({ task }) => taskView(after.get(task.id) ?? task, tz, now)), changes: result.changes, ...journalJson(result.entry) },
    text: result.changes.length === 0 ? 'No changes: it already looks like that.' : `${result.changes.join('\n')}${undoHint(result.entry)}`,
  };
}

export const tasksUpdate = defineCommand({
  path: ['tasks', 'update'],
  summary: 'Change a to-do; only the flags you give change. Its alarm follows.',
  positionals: [{ name: 'ref', description: 'Task id or 8+ character prefix.', required: true }],
  options: [{ name: 'title', type: 'string', description: 'New title.' }, ...TASK_FLAGS],
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal tasks update 1a2b3c4d --day 2027-01-09 --time 10:00'],
  async run({ rt, args }) {
    const ref = args.positionals[0] as string;
    return updateTasks(rt, [{ ref, spec: specOfFlags(args, stringOption(args, 'title')) }]);
  },
});

export type TaskAction = 'done' | 'reopen' | 'remove';

const ACTION_WORDS: Record<TaskAction, string> = { done: 'done', reopen: 'open again', remove: 'deleted' };

export async function actOnTasks(rt: Runtime, action: TaskAction, refs: readonly string[]): Promise<CommandOutput> {
  if (refs.length === 0 || refs.length > MAX_TASKS_AT_ONCE) throw new CliError('invalid_input', `Name 1 to ${MAX_TASKS_AT_ONCE} tasks.`);
  const { store, tz, now } = await openWorld(rt);
  const tasks = await store.listTasks();
  const chosen = [...new Map(refs.map((ref) => findTask(tasks, ref)).map((task) => [task.id, task])).values()];
  const patch: TaskWriteInput = action === 'done' ? { done_at: now.toISOString() } : action === 'reopen' ? { done_at: null } : { active: false };
  const needed = chosen.filter((task) => (action === 'done' ? task.done_at === null : action === 'reopen' ? task.done_at !== null : true));
  const result = await journalled(rt, store, async (recorder) => {
    const lines: string[] = [];
    for (const task of needed) {
      await recorder.updateTask(task, patch);
      lines.push(`"${task.title}" ${ACTION_WORDS[action]}`);
    }
    return { value: null, changes: lines };
  });
  return {
    data: { timezone: tz, changed: needed.map((task) => task.id), changes: result.changes, ...journalJson(result.entry) },
    text: result.changes.length === 0 ? `Nothing to do: already ${ACTION_WORDS[action]}.` : `${result.changes.join('\n')}${undoHint(result.entry)}`,
  };
}

const actionCommand = (action: TaskAction, summary: string) =>
  defineCommand({
    path: ['tasks', action],
    summary,
    positionals: [{ name: 'ref', description: 'Task ids or 8+ character prefixes.', required: true, variadic: true }],
    writes: true,
    needsLogin: true,
    run: ({ rt, args }) => actOnTasks(rt, action, args.positionals),
  });

export const tasksDone = actionCommand('done', 'Tick to-dos off; one that would have rung no longer does.');
export const tasksReopen = actionCommand('reopen', 'Untick to-dos.');
export const tasksRemove = actionCommand('remove', 'Delete to-dos (soft: undo brings them back).');
