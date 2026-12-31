import {
  DEFAULT_DAY_WINDOW,
  buildModeTimeline,
  busySlotsOf,
  flexibleItemOf,
  isRealDate,
  planDay,
  plannableTasks,
  suggestedForDay,
  zonedDate,
  type DayWindow,
  type UnplannedItem,
} from '@alarm-calendar/core';

import { booleanOption, listOption, numberOption, stringOption } from '../args';
import { CliError } from '../errors';
import { plural } from '../output/render';
import { viewInstant } from '../output/time-format';
import type { Runtime } from '../runtime';

import { defineCommand, type CommandOutput } from './command';
import { loadModeConfig } from './read-commands';
import { findByRef, journalJson, journalled, openWorld, undoHint } from './support';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const REASONS: Record<UnplannedItem['reason'], string> = {
  deadline: 'does not fit before its deadline',
  no_room: 'no free stretch is long enough',
};

export interface DayPlanRequest {
  /** Default: today. */
  day?: string | undefined;
  window?: Partial<DayWindow> | undefined;
  /** Task ids to place; default: what the app would suggest for that day. */
  tasks?: readonly string[] | undefined;
}

/** "Plan my day", as the app's screen does it. Without `apply` nothing is written. */
export async function planMyDay(rt: Runtime, request: DayPlanRequest, apply: boolean): Promise<CommandOutput> {
  const { store, settings, tz, now } = await openWorld(rt);
  const today = zonedDate(now, tz);
  const day = request.day ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRealDate(day)) throw new CliError('invalid_input', `"${day}" is not a date like ${today}.`);
  if (day < today) throw new CliError('invalid_input', 'That day has passed.');
  const window = { ...DEFAULT_DAY_WINDOW, ...request.window };
  if (!TIME.test(window.from) || !TIME.test(window.to) || window.from >= window.to) throw new CliError('invalid_input', 'The hours must be two times like 08:00 and 22:00, in that order.');
  if (!Number.isInteger(window.breakMin) || window.breakMin < 0 || window.breakMin > 60) throw new CliError('invalid_input', 'The break is 0 to 60 minutes.');

  const [allTasks, events, config, cheatDays] = await Promise.all([store.listTasks(), store.listEvents(), loadModeConfig(store), store.listCheatDays()]);
  const offered = plannableTasks(allTasks, day, now);
  const suggested = suggestedForDay(allTasks, day, now, tz);
  const chosen = request.tasks === undefined ? offered.filter((task) => suggested.has(task.id)) : [...new Set(request.tasks.map((ref) => findByRef(offered, ref, 'task')))];
  const busy = busySlotsOf(events, day, settings, cheatDays, buildModeTimeline(config, settings), new Set(chosen.map((task) => task.id)));
  const plan = planDay({ day, tz, now, window, busy, items: chosen.map(flexibleItemOf) });

  const clock = (iso: string): string => viewInstant(iso, tz).local.slice(11);
  const lines = plan.planned.map((item) => `${clock(item.start)} to ${clock(item.end)}  ${item.title}`);
  const left = plan.unplanned.map((item) => `not planned: ${item.title} (${REASONS[item.reason]})`);
  const data = {
    timezone: tz,
    day,
    hours: window,
    planned: plan.planned.map((item) => ({ task_id: item.id, title: item.title, start: viewInstant(item.start, tz), end: viewInstant(item.end, tz) })),
    not_planned: plan.unplanned.map((item) => ({ task_id: item.id, title: item.title, reason: REASONS[item.reason] })),
    busy: plan.busy.map((slot) => ({ title: slot.title, start: clock(slot.start), end: clock(slot.end), prayer: slot.prayer })),
    other_tasks: offered.filter((task) => !chosen.includes(task)).map((task) => ({ task_id: task.id, title: task.title })),
  };
  if (!apply) {
    return { data: { applied: false, ...data }, text: [`Plan for ${day} (nothing written yet; add --apply to do it)`, ...lines, ...left].join('\n') };
  }
  const byId = new Map(chosen.map((task) => [task.id, task]));
  const result = await journalled(rt, store, async (recorder) => {
    for (const item of plan.planned) {
      const task = byId.get(item.id);
      if (task === undefined) continue;
      const minutes = Math.round((Date.parse(item.end) - Date.parse(item.start)) / 60_000);
      await recorder.updateTask(task, { scheduled_on: day, scheduled_at: item.start, duration_min: minutes });
    }
    return { value: null, changes: lines };
  });
  return {
    data: { applied: true, ...data, changes: result.changes, ...journalJson(result.entry) },
    text: [`Planned ${plural(plan.planned.length, 'to-do')} for ${day}`, ...lines, ...left].join('\n') + undoHint(result.entry),
  };
}

export const dayPlan = defineCommand({
  path: ['day', 'plan'],
  summary: 'Put to-dos into the free time of a day, around prayers and alarms. Shows the plan; --apply writes it.',
  positionals: [{ name: 'day', description: 'yyyy-MM-dd. Default today.' }],
  options: [
    { name: 'tasks', type: 'list', value: 'id,id', description: 'Which to-dos. Default: those for that day, late ones, and those due by then.' },
    { name: 'from', type: 'string', value: 'HH:mm', description: `Earliest start. Default ${DEFAULT_DAY_WINDOW.from}.` },
    { name: 'to', type: 'string', value: 'HH:mm', description: `Latest end. Default ${DEFAULT_DAY_WINDOW.to}.` },
    { name: 'break', type: 'number', value: '0-60', description: `Minutes free after each. Default ${DEFAULT_DAY_WINDOW.breakMin}.` },
    { name: 'apply', type: 'boolean', description: 'Give the to-dos these times (they then ring).' },
  ],
  writes: true,
  needsLogin: true,
  examples: ['alarm-cal day plan', 'alarm-cal day plan 2027-01-09 --from 09:00 --to 18:00 --apply'],
  run({ rt, args }) {
    const from = stringOption(args, 'from');
    const to = stringOption(args, 'to');
    const breakMin = numberOption(args, 'break');
    const window = { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }), ...(breakMin === undefined ? {} : { breakMin }) };
    return planMyDay(rt, { day: args.positionals[0], tasks: listOption(args, 'tasks'), window }, booleanOption(args, 'apply') === true);
  },
});
