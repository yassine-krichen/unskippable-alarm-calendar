import type { GoalRow } from '@alarm-calendar/core';
import { describe, expect, it } from 'vitest';

import { goalFormSchema, goalFormToWriteInput, goalToFormValues } from './goal-form';

const NOW = new Date('2027-01-20T10:00:00.000Z');
const goal: GoalRow = {
  id: 'g1', user_id: 'u1', title: 'Run', notes: null, deadline: '2027-06-01', target_value: 10, current_value: 10, unit: 'km',
  done_at: '2027-01-10T00:00:00.000Z', active: true, created_at: '2027-01-01T00:00:00.000Z', updated_at: '2027-01-01T00:00:00.000Z',
};

describe('the goal form', () => {
  it('starts three months out and needs a title and a number', () => {
    const values = goalToFormValues(null, '2027-01-20');
    expect(values).toMatchObject({ deadline: '2027-04-20', target: 1, current: 0 });
    expect(goalFormSchema.safeParse(values).success).toBe(false);
    expect(goalFormSchema.safeParse({ ...values, title: 'Read' }).success).toBe(true);
    expect(goalFormSchema.safeParse({ ...values, title: 'Read', target: 0 }).success).toBe(false);
    expect(goalFormSchema.safeParse({ ...values, title: 'Read', target: Number.NaN }).success).toBe(false);
  });

  it('is reached at its target, and open again when the target moves up', () => {
    const values = goalToFormValues(goal, '2027-01-20');
    expect(goalFormToWriteInput(values, goal, NOW).done_at).toBe(goal.done_at);
    expect(goalFormToWriteInput({ ...values, target: 20 }, goal, NOW).done_at).toBeNull();
    expect(goalFormToWriteInput(values, null, NOW).done_at).toBe(NOW.toISOString());
  });
});
