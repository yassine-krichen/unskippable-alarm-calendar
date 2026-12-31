import type { TaskRow, TaskWriteInput } from '@alarm-calendar/core';

import { loadEvents } from '@/features/events/events-store';
import type { Result } from '@/lib/result';
import { createRowStore } from '@/lib/row-store';

import { createTask, fetchTasks, updateTask } from './tasks-api';

const store = createRowStore<TaskRow>(fetchTasks);

export const useTasksStore = store.use;
export const loadTasks = store.load;
export const resetTasks = store.reset;
export const applyRemoteTask = store.applyRemote;

const ringsAt = (task: Pick<TaskRow, 'scheduled_at' | 'done_at' | 'active'> | undefined): string | null =>
  task === undefined || !task.active || task.done_at !== null ? null : task.scheduled_at;

/** Saves a task. Its alarm is changed by the database, so the alarms are read again when it has, or had, one. */
export async function saveTask(id: string | null, input: TaskWriteInput): Promise<Result<TaskRow>> {
  const before = store.use.getState().rows.find((task) => task.id === id);
  const result = id === null ? await createTask(input) : await updateTask(id, input);
  if (result.data === null) return result;
  store.put(result.data);
  if (ringsAt(before) !== null || ringsAt(result.data) !== null) void loadEvents();
  return result;
}

export function setTaskDone(task: TaskRow, done: boolean, now: Date = new Date()): Promise<Result<TaskRow>> {
  return saveTask(task.id, { done_at: done ? now.toISOString() : null });
}

/** Delete is a soft delete, like alarms. */
export function removeTask(id: string): Promise<Result<TaskRow>> {
  return saveTask(id, { active: false });
}
