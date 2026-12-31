import { MAX_TASK_TITLE, scheduleColumns, type AlarmLevel, type TaskList, type TaskRow, type TaskWriteInput } from '@alarm-calendar/core';
import { z } from 'zod';

import { instantFromZoned, isRealDate, zonedParts } from '@/lib/zoned-time';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const optionalDate = z.union([z.literal(''), z.string().refine(isRealDate, 'Pick a real date.')]);
const optionalTime = z.union([z.literal(''), z.string().regex(TIME, 'Enter a time like 08:30.')]);

export const taskFormSchema = z
  .object({
    list: z.enum(['todo', 'buy']),
    title: z.string().trim().min(1, 'Give it a name.').max(MAX_TASK_TITLE, `Keep it under ${MAX_TASK_TITLE} characters.`),
    notes: z.string().max(2000, 'Keep notes under 2000 characters.'),
    /** '' = no day. */
    day: optionalDate,
    /** '' = no time. */
    time: optionalTime,
    alarmLevel: z.enum(['hard', 'normal', 'soft']).nullable(),
    /** 0 = not said. */
    durationMin: z.number('Enter minutes.').int('Use whole minutes.').min(0).max(1440, 'At most 24 hours.'),
    deadlineDay: optionalDate,
    deadlineTime: optionalTime,
    goalId: z.string().nullable(),
  })
  .superRefine((values, ctx) => {
    if (values.time !== '' && values.day === '') {
      ctx.addIssue({ code: 'custom', path: ['day'], message: 'Pick the day too, or clear the time.' });
    }
    if (values.deadlineTime !== '' && values.deadlineDay === '') {
      ctx.addIssue({ code: 'custom', path: ['deadlineDay'], message: 'Pick the day too, or clear the time.' });
    }
  });

export type TaskFormValues = z.infer<typeof taskFormSchema>;

export function emptyTaskForm(list: TaskList): TaskFormValues {
  return { list, title: '', notes: '', day: '', time: '', alarmLevel: null, durationMin: 0, deadlineDay: '', deadlineTime: '', goalId: null };
}

/** A deadline with no time is the end of its day. */
const END_OF_DAY = '23:59';

export function taskToFormValues(task: TaskRow, tz: string): TaskFormValues {
  const at = task.scheduled_at === null ? null : zonedParts(new Date(task.scheduled_at), tz);
  const deadline = task.deadline_at === null ? null : zonedParts(new Date(task.deadline_at), tz);
  return {
    list: task.list,
    title: task.title,
    notes: task.notes ?? '',
    day: at?.date ?? task.scheduled_on ?? '',
    time: at?.time ?? '',
    alarmLevel: task.alarm_level as AlarmLevel | null,
    durationMin: task.duration_min ?? 0,
    deadlineDay: deadline?.date ?? '',
    deadlineTime: deadline === null || deadline.time === END_OF_DAY ? '' : deadline.time,
    goalId: task.goal_id ?? null,
  };
}

export function taskFormToWriteInput(values: TaskFormValues, tz: string): TaskWriteInput {
  const notes = values.notes.trim();
  return {
    list: values.list,
    title: values.title.trim(),
    notes: notes === '' ? null : notes,
    ...scheduleColumns(values.day === '' ? null : values.day, values.time === '' ? null : values.time, tz),
    alarm_level: values.alarmLevel,
    duration_min: values.durationMin === 0 ? null : values.durationMin,
    deadline_at:
      values.deadlineDay === '' ? null : instantFromZoned(values.deadlineDay, values.deadlineTime === '' ? END_OF_DAY : values.deadlineTime, tz).toISOString(),
    goal_id: values.goalId,
  };
}
