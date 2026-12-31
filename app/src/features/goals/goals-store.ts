import type { GoalRow, GoalWriteInput } from '@alarm-calendar/core';

import type { Result } from '@/lib/result';
import { createRowStore } from '@/lib/row-store';

import { createGoal, fetchGoals, updateGoal } from './goals-api';

const store = createRowStore<GoalRow>(fetchGoals);

export const useGoalsStore = store.use;
export const loadGoals = store.load;
export const resetGoals = store.reset;
export const applyRemoteGoal = store.applyRemote;

export async function saveGoal(id: string | null, input: GoalWriteInput): Promise<Result<GoalRow>> {
  const result = id === null ? await createGoal(input) : await updateGoal(id, input);
  if (result.data !== null) store.put(result.data);
  return result;
}

/** Moves the number along; reaching the target finishes the goal, and going back under it opens it again. */
export function setGoalValue(goal: GoalRow, value: number, now: Date = new Date()): Promise<Result<GoalRow>> {
  const next = Math.max(0, value);
  return saveGoal(goal.id, {
    current_value: next,
    done_at: next >= goal.target_value ? (goal.done_at ?? now.toISOString()) : null,
  });
}
