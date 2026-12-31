import { DEFAULT_ITEM_MINUTES } from './day-plan';
import type { ReviewEntry } from './review';
import type { TaskRow } from './tasks';
import type { EventRow } from './types';
import { dayNumberFromDateString } from './time-zone';

/**
 * Goals (table goals): a few, each with a day to reach it by and a number that says whether it was. Habits and to-dos
 * link to one, which is how a week's time adds up per goal.
 */
export interface GoalRow {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  /** 'yyyy-MM-dd'. */
  deadline: string;
  /** Reached at `target_value` of `unit`: 10 "km", 3 "modules", 1 "" for simply done. */
  target_value: number;
  current_value: number;
  unit: string;
  done_at: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type GoalWriteInput = Partial<
  Pick<GoalRow, 'title' | 'notes' | 'deadline' | 'target_value' | 'current_value' | 'unit' | 'done_at' | 'active'>
>;

export const GOAL_COLUMNS = 'id, user_id, title, notes, deadline, target_value, current_value, unit, done_at, active, created_at, updated_at';
export const MAX_GOAL_TITLE = 120;
export const MAX_GOAL_UNIT = 20;
/** More than a few goals is a list of wishes; the app says so but does not forbid it. */
export const FEW_GOALS = 4;

/** 0 to 100, whole. */
export function goalProgress(goal: Pick<GoalRow, 'current_value' | 'target_value' | 'done_at'>): number {
  if (goal.done_at !== null) return 100;
  if (goal.target_value <= 0) return 0;
  // Not 100 before it is reached: 99.6% is not there yet.
  return Math.max(0, Math.min(100, Math.floor((goal.current_value / goal.target_value) * 100)));
}

/** "4 of 10 km". */
export function goalAmount(goal: Pick<GoalRow, 'current_value' | 'target_value' | 'unit'>): string {
  return `${goal.current_value} of ${goal.target_value}${goal.unit === '' ? '' : ` ${goal.unit}`}`;
}

export type GoalPace = 'done' | 'late' | 'behind' | 'on_track';

/**
 * How a goal is doing against its own calendar: behind when less of it is done than of the time since it was set, by
 * more than a tenth.
 */
export function goalPace(goal: Pick<GoalRow, 'current_value' | 'target_value' | 'done_at' | 'deadline' | 'created_at'>, today: string, createdDay: string): GoalPace {
  if (goal.done_at !== null || goalProgress(goal) >= 100) return 'done';
  if (goal.deadline < today) return 'late';
  const start = dayNumberFromDateString(createdDay);
  const span = dayNumberFromDateString(goal.deadline) - start;
  const passed = span <= 0 ? 1 : (dayNumberFromDateString(today) - start) / span;
  return goalProgress(goal) / 100 + 0.1 < passed ? 'behind' : 'on_track';
}

export function daysLeft(goal: Pick<GoalRow, 'deadline'>, today: string): number {
  return dayNumberFromDateString(goal.deadline) - dayNumberFromDateString(today);
}

export interface GoalTime {
  goalId: string;
  minutes: number;
  habitsDone: number;
  tasksDone: number;
}

export interface TimeByGoal {
  /** One entry per goal, in the order given, those with nothing included: that is the point of looking. */
  goals: GoalTime[];
  /** Done, but linked to no goal. Prayers and one-off alarms are left out: they are not meant to serve one. */
  unlinkedMinutes: number;
}

/**
 * Where the time went: the blocks of the habits that were done (a partial one by its share) and the to-dos ticked off.
 */
export function timeByGoal(
  goals: ReadonlyArray<Pick<GoalRow, 'id'>>,
  events: readonly EventRow[],
  entries: readonly ReviewEntry[],
  tasksDone: readonly TaskRow[]
): TimeByGoal {
  const byGoal = new Map(goals.map((goal) => [goal.id, { goalId: goal.id, minutes: 0, habitsDone: 0, tasksDone: 0 }]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  let unlinked = 0;
  for (const entry of entries) {
    if (entry.outcome !== 'done' && entry.outcome !== 'partial') continue;
    const event = eventById.get(entry.eventId);
    // The alarm of a to-do counts through the to-do.
    if (event === undefined || event.task_id != null) continue;
    const minutes = entry.minutes * ((entry.percent ?? 100) / 100);
    const goal = event.goal_id == null ? undefined : byGoal.get(event.goal_id);
    if (goal !== undefined) {
      goal.minutes += minutes;
      goal.habitsDone += 1;
    } else if (!entry.prayer && entry.repeating) {
      unlinked += minutes;
    }
  }
  for (const task of tasksDone) {
    if (task.list !== 'todo') continue;
    const minutes = task.duration_min ?? DEFAULT_ITEM_MINUTES;
    const goal = task.goal_id === null ? undefined : byGoal.get(task.goal_id);
    if (goal === undefined) unlinked += minutes;
    else {
      goal.minutes += minutes;
      goal.tasksDone += 1;
    }
  }
  return { goals: [...byGoal.values()].map((goal) => ({ ...goal, minutes: Math.round(goal.minutes) })), unlinkedMinutes: Math.round(unlinked) };
}
