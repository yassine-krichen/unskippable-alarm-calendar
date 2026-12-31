import { MAX_GOAL_TITLE, MAX_GOAL_UNIT, type GoalRow, type GoalWriteInput } from '@alarm-calendar/core';
import { z } from 'zod';

import { addDays, isRealDate } from '@/lib/zoned-time';

const MAX_VALUE = 1_000_000;

export const goalFormSchema = z.object({
  title: z.string().trim().min(1, 'Say what you want to reach.').max(MAX_GOAL_TITLE, `Keep it under ${MAX_GOAL_TITLE} characters.`),
  deadline: z.string().refine(isRealDate, 'Pick a day to reach it by.'),
  target: z.number('Enter a number.').positive('Must be more than 0.').max(MAX_VALUE, 'That is too large.'),
  current: z.number('Enter a number.').min(0, 'Can not be negative.').max(MAX_VALUE, 'That is too large.'),
  unit: z.string().trim().max(MAX_GOAL_UNIT, `Keep it under ${MAX_GOAL_UNIT} characters.`),
  notes: z.string().max(2000, 'Keep notes under 2000 characters.'),
});

export type GoalFormValues = z.infer<typeof goalFormSchema>;

const DEFAULT_GOAL_DAYS = 90;

export function goalToFormValues(goal: GoalRow | null, today: string): GoalFormValues {
  if (goal === null) return { title: '', deadline: addDays(today, DEFAULT_GOAL_DAYS), target: 1, current: 0, unit: '', notes: '' };
  return {
    title: goal.title,
    deadline: goal.deadline,
    target: goal.target_value,
    current: goal.current_value,
    unit: goal.unit,
    notes: goal.notes ?? '',
  };
}

export function goalFormToWriteInput(values: GoalFormValues, before: GoalRow | null, now: Date): GoalWriteInput {
  const notes = values.notes.trim();
  return {
    title: values.title.trim(),
    deadline: values.deadline,
    target_value: values.target,
    current_value: values.current,
    unit: values.unit.trim(),
    notes: notes === '' ? null : notes,
    done_at: values.current >= values.target ? (before?.done_at ?? now.toISOString()) : null,
  };
}
