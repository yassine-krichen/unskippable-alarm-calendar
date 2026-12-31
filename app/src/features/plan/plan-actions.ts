import type { DayPlan, TaskRow } from '@alarm-calendar/core';

import { saveTask, useTasksStore } from '@/features/tasks/tasks-store';
import { readDevicePreference, writeDevicePreference } from '@/lib/device-preference';
import { z } from 'zod';

const UNDO_KEY = 'alarm-calendar.last-day-plan';

const undoSchema = z.object({
  day: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      /** The time the plan gave it: undo leaves a to-do alone once someone moved it again. */
      plannedAt: z.string(),
      before: z.object({
        scheduled_on: z.string().nullable(),
        scheduled_at: z.string().nullable(),
        duration_min: z.number().nullable(),
      }),
    })
  ),
});

export type PlanUndo = z.infer<typeof undoSchema>;

/** The last applied plan of this device, so undo also works after leaving the screen. */
export function readPlanUndo(): PlanUndo | null {
  try {
    const parsed = undoSchema.safeParse(JSON.parse(readDevicePreference(UNDO_KEY) ?? 'null'));
    return parsed.success && parsed.data.items.length > 0 ? parsed.data : null;
  } catch {
    return null;
  }
}

function keepPlanUndo(undo: PlanUndo | null): void {
  writeDevicePreference(UNDO_KEY, JSON.stringify(undo));
}

export interface PlanOutcome {
  changed: number;
  failed: number;
}

/** Gives every planned to-do its time. One write each; what failed is counted, and undo covers what was written. */
export async function applyDayPlan(plan: DayPlan, tasks: readonly TaskRow[]): Promise<PlanOutcome> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const undo: PlanUndo = { day: plan.day, items: [] };
  let failed = 0;
  for (const item of plan.planned) {
    const task = byId.get(item.id);
    if (task === undefined) continue;
    const minutes = Math.round((Date.parse(item.end) - Date.parse(item.start)) / 60_000);
    const result = await saveTask(item.id, { scheduled_on: plan.day, scheduled_at: item.start, duration_min: minutes });
    if (result.error !== null) {
      failed += 1;
      continue;
    }
    undo.items.push({
      id: item.id,
      plannedAt: item.start,
      before: { scheduled_on: task.scheduled_on, scheduled_at: task.scheduled_at, duration_min: task.duration_min },
    });
  }
  if (undo.items.length > 0) keepPlanUndo(undo);
  return { changed: undo.items.length, failed };
}

/** Puts every to-do of the last plan back, except one that was moved, done or deleted since. */
export async function undoDayPlan(undo: PlanUndo): Promise<PlanOutcome> {
  const left: PlanUndo['items'] = [];
  let changed = 0;
  for (const item of undo.items) {
    const task = useTasksStore.getState().rows.find((row) => row.id === item.id);
    const untouched = task !== undefined && task.done_at === null && Date.parse(task.scheduled_at ?? '') === Date.parse(item.plannedAt);
    if (!untouched) continue;
    const result = await saveTask(item.id, item.before);
    if (result.error === null) changed += 1;
    else left.push(item);
  }
  keepPlanUndo(left.length === 0 ? null : { day: undo.day, items: left });
  return { changed, failed: left.length };
}
