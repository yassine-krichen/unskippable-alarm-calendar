import {
  MAX_GOAL_TITLE,
  MAX_GOAL_UNIT,
  daysLeft,
  goalAmount,
  goalPace,
  goalProgress,
  isHabit,
  zonedDate,
  type EventRow,
  type GoalPace,
  type GoalRow,
  type GoalWriteInput,
  type TaskRow,
} from '@alarm-calendar/core';
import { z } from 'zod';

import { booleanOption, numberOption, stringOption, type OptionSpec, type ParsedArgs } from '../args';
import { CliError } from '../errors';
import { dateString } from '../events/event-spec';
import { plural, renderTable } from '../output/render';
import type { Runtime } from '../runtime';

import { defineCommand, type CommandOutput } from './command';
import { assertNotTaskAlarm, findByRef, findEventRef, isUserAlarm, journalJson, journalled, openWorld, undoHint } from './support';

const MAX_VALUE = 1_000_000;
const MAX_LINKS = 100;

/** One goal in friendly terms. A field left out stays as it is. */
export const goalSpecSchema = z.strictObject({
  title: z.string().trim().min(1).max(MAX_GOAL_TITLE).optional().describe('What to reach, 1 to 120 characters.'),
  deadline: dateString.optional().describe('The day to reach it by.'),
  target: z.number().positive().max(MAX_VALUE).optional().describe('The number that means it is reached, like 10 for 10 km. 1 for something simply done or not. Default 1.'),
  current: z.number().min(0).max(MAX_VALUE).optional().describe('Where it stands now. At the target it is reached. Default 0.'),
  unit: z.string().trim().max(MAX_GOAL_UNIT).optional().describe('What is counted, like km or chapters.'),
  notes: z.string().max(2000).nullable().optional().describe('Why it matters; null clears it.'),
});
export type GoalSpec = z.infer<typeof goalSpecSchema>;

function goalColumns(spec: GoalSpec, before: GoalRow | null, now: Date): GoalWriteInput {
  const patch: GoalWriteInput = {};
  if (spec.title !== undefined) patch.title = spec.title;
  if (spec.deadline !== undefined) patch.deadline = spec.deadline;
  if (spec.target !== undefined) patch.target_value = spec.target;
  if (spec.current !== undefined) patch.current_value = spec.current;
  if (spec.unit !== undefined) patch.unit = spec.unit;
  if (spec.notes !== undefined) patch.notes = spec.notes === null || spec.notes.trim() === '' ? null : spec.notes.trim();
  if (spec.target !== undefined || spec.current !== undefined) {
    const reached = (spec.current ?? before?.current_value ?? 0) >= (spec.target ?? before?.target_value ?? 1);
    patch.done_at = reached ? (before?.done_at ?? now.toISOString()) : null;
  }
  return patch;
}

const PACE_TEXT: Record<GoalPace, string> = { done: 'reached', late: 'past its day', behind: 'falling behind', on_track: 'on track' };

export interface GoalView {
  id: string;
  title: string;
  notes: string | null;
  deadline: string;
  days_left: number;
  amount: string;
  current: number;
  target: number;
  unit: string;
  percent: number;
  pace: string;
  linked_alarms: string[];
  linked_todos: string[];
}

export function goalView(goal: GoalRow, events: readonly EventRow[], tasks: readonly TaskRow[], tz: string, now: Date): GoalView {
  const today = zonedDate(now, tz);
  return {
    id: goal.id,
    title: goal.title,
    notes: goal.notes,
    deadline: goal.deadline,
    days_left: daysLeft(goal, today),
    amount: goalAmount(goal),
    current: goal.current_value,
    target: goal.target_value,
    unit: goal.unit,
    percent: goalProgress(goal),
    pace: PACE_TEXT[goalPace(goal, today, zonedDate(new Date(goal.created_at), tz))],
    linked_alarms: events.filter((event) => event.active && event.goal_id === goal.id && event.task_id == null).map((event) => event.title),
    linked_todos: tasks.filter((task) => task.active && task.done_at === null && task.goal_id === goal.id).map((task) => task.title),
  };
}

const findGoal = (goals: readonly GoalRow[], ref: string): GoalRow => findByRef(goals.filter((goal) => goal.active), ref, 'goal');

export const goalsList = defineCommand({
  path: ['goals', 'list'],
  summary: 'Goals with how far each one is, how it keeps up with its day, and what is linked to it.',
  options: [{ name: 'all', type: 'boolean', description: 'Include the ones already reached.' }],
  writes: false,
  needsLogin: true,
  examples: ['alarm-cal goals list --json'],
  async run({ rt, args }) {
    const { store, tz, now } = await openWorld(rt);
    const [goals, events, tasks] = await Promise.all([store.listGoals(), store.listEvents(), store.listTasks()]);
    const all = booleanOption(args, 'all') === true;
    const views = goals.filter((goal) => goal.active && (all || goal.done_at === null)).map((goal) => goalView(goal, events, tasks, tz, now));
    const rows = views.map((view) => [view.id.slice(0, 8), view.title, view.amount, `${view.percent}%`, view.deadline, view.pace, String(view.linked_alarms.length + view.linked_todos.length)]);
    return {
      data: { timezone: tz, count: views.length, goals: views },
      text: views.length === 0 ? 'No open goals.' : `${plural(views.length, 'goal')}\n${renderTable(['id', 'goal', 'amount', 'done', 'by', 'pace', 'linked'], rows)}`,
    };
  },
});

export async function addGoal(rt: Runtime, spec: GoalSpec): Promise<CommandOutput> {
  if (spec.title === undefined || spec.deadline === undefined) throw new CliError('invalid_input', 'A goal needs a title and a day to reach it by.');
  const { store, tz, now } = await openWorld(rt);
  const input = goalColumns({ target: 1, current: 0, ...spec }, null, now);
  const result = await journalled(rt, store, async (recorder) => {
    const goal = await recorder.createGoal(input);
    return { value: goal, changes: [`added the goal "${goal.title}" (${goalAmount(goal)}, by ${goal.deadline})`] };
  });
  return {
    data: { timezone: tz, goal: goalView(result.value, [], [], tz, now), changes: result.changes, ...journalJson(result.entry) },
    text: `${result.changes.join('\n')}${undoHint(result.entry)}`,
  };
}

export async function updateGoal(rt: Runtime, ref: string, spec: GoalSpec): Promise<CommandOutput> {
  const { store, tz, now } = await openWorld(rt);
  const [goals, events, tasks] = await Promise.all([store.listGoals(), store.listEvents(), store.listTasks()]);
  const goal = findGoal(goals, ref);
  const patch = Object.fromEntries(Object.entries(goalColumns(spec, goal, now)).filter(([column, value]) => goal[column as keyof GoalRow] !== value)) as GoalWriteInput;
  const result = await journalled(rt, store, async (recorder) => {
    if (Object.keys(patch).length === 0) return { value: goal, changes: [] };
    const after = await recorder.updateGoal(goal, patch);
    const moved = goalAmount(after) === goalAmount(goal) ? '' : `: ${goalAmount(goal)} -> ${goalAmount(after)}`;
    const reached = after.done_at !== null && goal.done_at === null ? ', reached' : '';
    return { value: after, changes: [`changed the goal "${goal.title}"${after.title === goal.title ? '' : ` to "${after.title}"`}${moved}${after.deadline === goal.deadline ? '' : `, now by ${after.deadline}`}${reached}`] };
  });
  return {
    data: { timezone: tz, goal: goalView(result.value, events, tasks, tz, now), changes: result.changes, ...journalJson(result.entry) },
    text: result.changes.length === 0 ? 'No changes: it already looks like that.' : `${result.changes.join('\n')}${undoHint(result.entry)}`,
  };
}

export async function removeGoal(rt: Runtime, ref: string): Promise<CommandOutput> {
  const { store, tz } = await openWorld(rt);
  const goal = findGoal(await store.listGoals(), ref);
  const result = await journalled(rt, store, async (recorder) => {
    await recorder.updateGoal(goal, { active: false });
    return { value: null, changes: [`deleted the goal "${goal.title}"; what was linked to it stays`] };
  });
  return { data: { timezone: tz, changes: result.changes, ...journalJson(result.entry) }, text: `${result.changes.join('\n')}${undoHint(result.entry)}` };
}

/** Links alarms and to-dos to a goal, or to none when `goalRef` is null. */
export async function linkToGoal(rt: Runtime, goalRef: string | null, alarms: readonly string[], todos: readonly string[]): Promise<CommandOutput> {
  if (alarms.length + todos.length === 0 || alarms.length + todos.length > MAX_LINKS) throw new CliError('invalid_input', `Name 1 to ${MAX_LINKS} alarms or to-dos.`);
  const { store, tz } = await openWorld(rt);
  const [goals, events, tasks] = await Promise.all([store.listGoals(), store.listEvents(), store.listTasks()]);
  const goal = goalRef === null ? null : findGoal(goals, goalRef);
  const chosenEvents = alarms.map((ref) => findEventRef(events, ref));
  for (const event of chosenEvents) {
    if (!isUserAlarm(event)) throw new CliError('invalid_input', `"${event.title}" is a prayer alarm, managed in the app.`);
    assertNotTaskAlarm(event);
  }
  const chosenTasks = todos.map((ref) => findByRef(tasks.filter((task) => task.active), ref, 'task'));
  const goalId = goal?.id ?? null;
  const to = goal === null ? 'no goal' : `"${goal.title}"`;
  const oneOff = chosenEvents.filter((event) => goal !== null && !isHabit(event)).map((event) => `"${event.title}" does not repeat, so it counts only once.`);
  const result = await journalled(rt, store, async (recorder) => {
    const changes: string[] = [];
    for (const event of chosenEvents) {
      if ((event.goal_id ?? null) === goalId) continue;
      await recorder.updateEvent(event, { goal_id: goalId });
      changes.push(`linked "${event.title}" to ${to}`);
    }
    for (const task of chosenTasks) {
      if (task.goal_id === goalId) continue;
      await recorder.updateTask(task, { goal_id: goalId });
      changes.push(`linked "${task.title}" to ${to}`);
    }
    return { value: null, changes };
  });
  return {
    data: { timezone: tz, changes: result.changes, warnings: oneOff, ...journalJson(result.entry) },
    text: result.changes.length === 0 ? 'Nothing to do: already linked like that.' : `${result.changes.join('\n')}${undoHint(result.entry)}`,
  };
}

const GOAL_FLAGS: readonly OptionSpec[] = [
  { name: 'by', type: 'string', value: 'yyyy-MM-dd', description: 'The day to reach it by.' },
  { name: 'target', type: 'number', value: '10', description: 'The number that means it is reached. Default 1.' },
  { name: 'current', type: 'number', value: '4', description: 'Where it stands now; at the target it is reached.' },
  { name: 'unit', type: 'string', value: 'km', description: 'What is counted.' },
  { name: 'notes', type: 'string', description: 'Why it matters; an empty string clears it.' },
];

function goalSpecOf(args: ParsedArgs, title: string | undefined): GoalSpec {
  const given = {
    title,
    deadline: stringOption(args, 'by'),
    target: numberOption(args, 'target'),
    current: numberOption(args, 'current'),
    unit: stringOption(args, 'unit'),
    notes: stringOption(args, 'notes'),
  };
  const parsed = goalSpecSchema.safeParse(Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)));
  if (!parsed.success) throw new CliError('invalid_input', parsed.error.issues.map((issue) => `${issue.path.join('.') || 'goal'}: ${issue.message}`).join('; '));
  return parsed.data;
}

export const goalsAdd = defineCommand({
  path: ['goals', 'add'],
  summary: 'Set a goal: something measurable and a day to reach it by.',
  positionals: [{ name: 'title', description: 'What to reach.', required: true, variadic: true }],
  options: GOAL_FLAGS,
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal goals add "Run 10 km" --by 2027-04-01 --target 10 --unit km'],
  run: ({ rt, args }) => addGoal(rt, goalSpecOf(args, args.positionals.join(' '))),
});

export const goalsUpdate = defineCommand({
  path: ['goals', 'update'],
  summary: 'Change a goal or say how far it is; only the flags you give change.',
  positionals: [{ name: 'ref', description: 'Goal id or 8+ character prefix.', required: true }],
  options: [{ name: 'title', type: 'string', description: 'New title.' }, ...GOAL_FLAGS],
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal goals update 1a2b3c4d --current 6'],
  run: ({ rt, args }) => updateGoal(rt, args.positionals[0] as string, goalSpecOf(args, stringOption(args, 'title'))),
});

export const goalsRemove = defineCommand({
  path: ['goals', 'remove'],
  summary: 'Delete a goal (soft: undo brings it back). Linked alarms and to-dos stay.',
  positionals: [{ name: 'ref', description: 'Goal id or 8+ character prefix.', required: true }],
  writes: true,
  needsLogin: true,
  run: ({ rt, args }) => removeGoal(rt, args.positionals[0] as string),
});

const LINK_FLAGS: readonly OptionSpec[] = [
  { name: 'alarms', type: 'string', value: 'ref,ref', description: 'Alarm ids or agent keys.' },
  { name: 'tasks', type: 'string', value: 'ref,ref', description: 'Task ids.' },
];

const refsOf = (args: ParsedArgs, name: string): string[] => (stringOption(args, name) ?? '').split(',').map((ref) => ref.trim()).filter((ref) => ref !== '');

export const goalsLink = defineCommand({
  path: ['goals', 'link'],
  summary: 'Link alarms and to-dos to a goal, so their time counts towards it.',
  positionals: [{ name: 'ref', description: 'Goal id or 8+ character prefix.', required: true }],
  options: LINK_FLAGS,
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal goals link 1a2b3c4d --alarms workout/push-day,workout/run'],
  run: ({ rt, args }) => linkToGoal(rt, args.positionals[0] as string, refsOf(args, 'alarms'), refsOf(args, 'tasks')),
});

export const goalsUnlink = defineCommand({
  path: ['goals', 'unlink'],
  summary: 'Take alarms and to-dos off their goal.',
  options: LINK_FLAGS,
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal goals unlink --alarms workout/run'],
  run: ({ rt, args }) => linkToGoal(rt, null, refsOf(args, 'alarms'), refsOf(args, 'tasks')),
});
